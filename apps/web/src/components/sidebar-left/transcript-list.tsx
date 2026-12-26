/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What's said, read like a script: a word is picked by a click, typed over by a double click, and takes a picture.

import CaptionsIcon from "lucide-solid/icons/captions";
import ChevronDownIcon from "lucide-solid/icons/chevron-down";
import EllipsisIcon from "lucide-solid/icons/ellipsis";
import ImagePlusIcon from "lucide-solid/icons/image-plus";
import PlusIcon from "lucide-solid/icons/plus";
import TrashIcon from "lucide-solid/icons/trash";
import XIcon from "lucide-solid/icons/x";
import { For, Index, Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";
import { toast } from "somoto";
import { assetName, type Asset } from "@plan.video/assets";
import { useWorld } from "@plan.video/koota-solid";
import { authoredElement } from "@plan.video/reconciler";
import { Computed, FrameRate, TextStyle, WebFonts, colorToHex, getSceneAncestor, getSourceFailure, isStyledWord, loadWebFont, parseColor, setPlayhead } from "@plan.video/runtime";

import { FontSelect } from "@/components/clips/font-select";
import { pairedPicture, setPairedPicture, showSetting } from "@/components/editor/editor-view";
import { Segmented } from "@/components/publish/controls";
import { TEXT_MOTION_PRESETS } from "@/components/sidebar-right/inspector/animation-types";
import { VoiceList, useCaptionVoices } from "@/components/sidebar-right/inspector/caption-voices";
import { useCaptionTranscript } from "@/components/sidebar-right/inspector/use-caption-transcript";
import { AssetThumbnail } from "@/components/ui/asset-thumbnail";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { Popover, PopoverContent, PopoverPortal } from "@/components/ui/popover";
import { droppedFiles, importFiles } from "@/engine/asset-actions";
import { getDocumentEditor } from "@/engine/editor";
import { useDerived, useEditor } from "@/engine/hooks";
import { useLibrary } from "@/engine/library";
import { LIBRARY_PICTURE_DRAG_TYPE, draggedLibraryPicture, libraryPictureAsset, pictureShare } from "@/engine/library-picture";
import { captionWordSelection, clearCaptionWordSelection, setCaptionWordSelection } from "@/engine/timeline/caption-word-selection";
import { captionOrigin, piecesOf, putPictureOnWords, removePictures, samePictures, scenePictures, showPictureWith, spanOf, takePicturesOffWords, wordRuns, type WordPicture, type WordSpan } from "@/engine/word-pictures";
import { editWordText, listWords, removeWords, replaceWords, type ListedWord } from "@/lib/caption-edit";
import { motionOf, moveWord, restyleWords, setWordText, type WordMotion } from "@/lib/caption-word-style";
import { peopleByName } from "@/lib/caption-voices";
import { learnCaptionWord } from "@/lib/caption-words";
import { LINE_COLORS } from "@/lib/clip-studio";
import { msg, t } from "@/lib/i18n";
import { searchRows, transcriptRows, type TranscriptRow } from "@/lib/transcript-rows";

import { LineWriter, lineTime, lineWriterOpen, setLineWriterOpen } from "./caption-line-writer";
import { WordPicturePicker, type PictureTarget } from "./word-picture-picker";

import type { Entity, World } from "koota";

const range = ({ first, last }: WordSpan) => Array.from({ length: last - first + 1 }, (_, index) => first + index);

function goTo(world: World, captions: Entity, seconds: number): void {
  const scene = getSceneAncestor(captions);
  if (scene) setPlayhead(world, scene, captionOrigin(world, captions) + seconds * (world.get(FrameRate)?.value ?? 30));
}

/** Goes to a line of the captions and picks its words. */
export function openTranscriptLine(world: World, captions: Entity, line: TranscriptRow): void {
  goTo(world, captions, line.start);
  getDocumentEditor(world).clearSelection();
  setCaptionWordSelection(captions, range(line));
}

/** The pictures that go with the captions' words, first to last. */
export function useWordPictures(entity: () => Entity, words: () => ReturnType<typeof listWords>) {
  const world = useWorld();
  const pictures = useDerived(() => scenePictures(world, entity()), samePictures);
  const origin = useDerived(() => captionOrigin(world, entity()));
  return createMemo(() => {
    const fps = world.get(FrameRate)?.value ?? 30;
    return pictures().flatMap((picture) => {
      const span = spanOf(picture, words(), origin(), fps);
      return span ? [{ ...picture, ...span }] : [];
    });
  });
}

export const picturesOn = <P extends WordSpan>(pictures: P[], span: WordSpan) => pictures.filter((entry) => entry.first <= span.last && entry.last >= span.first);

/** From the first word any of `pieces` goes with to the last. */
export function spanTogether(pieces: Entity[], pictures: Array<WordPicture & WordSpan>): WordSpan | undefined {
  const on = pictures.filter((picture) => pieces.includes(picture.entity));
  return on.length ? { first: Math.min(...on.map((entry) => entry.first)), last: Math.max(...on.map((entry) => entry.last)) } : undefined;
}

/** The word closest to a point: the line's at that height first, then the one nearest along it. */
function wordNear(within: HTMLElement, x: number, y: number): number | null {
  const away = (value: number, from: number, to: number) => Math.max(from - value, value - to, 0);
  const nearest = (elements: Iterable<HTMLElement>) => {
    let best: { element: HTMLElement; down: number; along: number } | undefined;
    for (const element of elements) {
      const box = element.getBoundingClientRect();
      const down = away(y, box.top, box.bottom);
      const along = away(x, box.left, box.right);
      if (!best || down < best.down || (down === best.down && along < best.along)) best = { element, down, along };
    }
    return best?.element;
  };
  const line = within.matches("[data-line] *") ? within : nearest(within.querySelectorAll<HTMLElement>("[data-line]"));
  const word = line && nearest(line.querySelectorAll<HTMLElement>("[data-word]"));
  return word ? Number(word.dataset.word) : null;
}

const DROPPABLE = [LIBRARY_PICTURE_DRAG_TYPE, "Files"];

type CaptionActions = {
  /** How many clips with sound are selected. */
  selected: number;
  /** Clips are being listened to, which is shown where the buttons go. */
  busy: boolean;
  onRedo(): void;
  onCaptionSelected(): void;
};

/** What the start page's buttons do, kept in reach once there are captions. Blue until the whole video has been listened to. */
function CaptionButtons(props: CaptionActions & { fresh: boolean }) {
  return (
    <div class="mx-2 mb-1.5 flex shrink-0 flex-wrap gap-1.5">
      <DropdownMenu placement="bottom-start">
        <DropdownMenuTrigger<typeof Button> as={Button} variant={props.fresh ? "default" : "secondary"} class="min-w-max grow basis-[calc(50%-0.1875rem)] gap-1.5">
          <CaptionsIcon class="size-3.5 shrink-0" />
          {t("Auto-caption")}
          <ChevronDownIcon class="size-3.5 shrink-0 opacity-70" />
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent class="w-60">
            <CaptionChoice label={t("Whole video")} hint={t("Replaces the captions below")} onSelect={props.onRedo} />
            <CaptionChoice
              label={props.selected > 1 ? t("Only the selected clips") : t("Only the selected clip")}
              hint={props.selected > 0 ? t("Keeps the other captions") : t("Select a clip on the timeline first")}
              dim={props.selected === 0}
              onSelect={props.onCaptionSelected}
            />
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenu>
      <Button variant="secondary" class="min-w-max grow basis-[calc(50%-0.1875rem)] gap-1.5" classList={{ "bg-secondary-hover": lineWriterOpen() }} aria-expanded={lineWriterOpen()} onClick={() => setLineWriterOpen(!lineWriterOpen())}>
        <PlusIcon class="size-3.5 shrink-0" />
        {t("Add a line")}
      </Button>
    </div>
  );
}

const CaptionChoice = (props: { label: string; hint: string; dim?: boolean; onSelect(): void }) => (
  <DropdownMenuItem class="h-auto py-1.5" onSelect={props.onSelect}>
    <span class="flex min-w-0 flex-col gap-0.5" classList={{ "opacity-60": props.dim }}>
      <span class="truncate">{props.label}</span>
      <span class="text-xxs text-muted-foreground">{props.hint}</span>
    </span>
  </DropdownMenuItem>
);

export function TranscriptList(props: CaptionActions & { entity: Entity; onRemove(): void }) {
  const world = useWorld();
  const editor = useEditor();
  const library = useLibrary();
  const captions = useCaptionTranscript(() => props.entity);
  const { transcript, commit } = captions;
  const voices = useCaptionVoices(() => props.entity, captions);
  const failure = useDerived(() => getSourceFailure(props.entity));
  const [query, setQuery] = createSignal("");
  const [typing, setTyping] = createSignal<number | null>(null);
  /** The pick the menu was opened for: another one, made on the timeline, closes it. */
  const [menuFor, setMenuFor] = createSignal<ReadonlySet<number> | null>(null);
  const [over, setOver] = createSignal<WordSpan | null>(null);
  /** The words a drag has gone over so far. */
  const [swept, setSwept] = createSignal<WordSpan | null>(null);
  let list!: HTMLDivElement;

  const words = createMemo(() => listWords(transcript() ?? []));
  // A line that reads the same stays the same row, so a new colour doesn't redraw the menu it was picked in.
  const lines = createMemo<TranscriptRow[]>((before) => {
    const known = new Map(before.map((line) => [JSON.stringify(line), line]));
    return transcriptRows(words()).map((line) => known.get(JSON.stringify(line)) ?? line);
  }, []);
  /** Those with captions, once more than one voice has. */
  const people = createMemo(() => {
    const on = voices.voices().map((voice, index) => ({ voice, name: voices.shortName(voice, index + 1) })).filter((entry) => !entry.voice.off);
    return on.length > 1 ? peopleByName(on) : [];
  });
  const personBySpeaker = createMemo(() => new Map(people().flatMap((person) => person.voices.map((voice) => [voice.speaker, person] as const))));
  const personOf = (line: TranscriptRow | undefined) => personBySpeaker().get(words()[line?.first ?? -1]?.speaker ?? "");
  const [only, setOnly] = createSignal<string | null>(null);
  const onlyPerson = createMemo(() => personBySpeaker().get(only() ?? ""));
  /** The line whose name is being typed. */
  const [naming, setNaming] = createSignal<number | null>(null);
  const shown = createMemo(() => searchRows(lines(), query()).filter((line) => !onlyPerson() || personOf(line) === onlyPerson()));
  /** The words in the list while some lines are left out of it. What's done to the list leaves the others alone. */
  const listed = createMemo(() => (onlyPerson() || query().trim() ? new Set(shown().flatMap(range)) : null));
  const pictures = useWordPictures(() => props.entity, words);
  const [voicesOpen, setVoicesOpen] = createSignal(false);
  let more!: HTMLButtonElement;
  const pickVoice: typeof voices.pick = (voice) => {
    editor.clearSelection();
    voices.pick(voice);
  };
  /** Subtitles, one clip's words or typed lines: the whole video hasn't been listened to. */
  const fromFile = useDerived(() => props.entity.isAlive() && !!authoredElement(props.entity)?.props.src);
  const offset = useDerived(() => (props.entity.isAlive() ? captionOrigin(world, props.entity) / (world.get(FrameRate)?.value ?? 30) : 0));
  const unsure = createMemo(() => words().filter((word) => word.unsure));

  const playing = useDerived(() => {
    const scene = getSceneAncestor(props.entity);
    if (!scene) return -1;
    const at = ((scene.get(Computed)?.localTime ?? 0) - captionOrigin(world, props.entity)) / (world.get(FrameRate)?.value ?? 30) + 0.001;
    let current = -1;
    for (const [index, line] of lines().entries()) {
      if (line.start > at) break;
      current = index;
    }
    return current;
  });
  const active = () => lines()[playing()];

  const picked = createMemo(() => {
    const selection = captionWordSelection();
    return selection?.entity === props.entity ? selection.indices : null;
  });
  const pickedSpan = (): WordSpan | null => {
    const indices = picked();
    return indices?.size ? { first: Math.min(...indices), last: Math.max(...indices) } : null;
  };
  const pairing = createMemo(() => {
    const picture = pairedPicture();
    return picture && scenePictureOf(picture);
  });
  const scenePictureOf = (entity: Entity): Asset | null => scenePictures(world, props.entity).find((picture) => picture.entity === entity)?.asset ?? null;
  const pairedSpan = createMemo((): WordSpan | undefined => {
    const picture = pairedPicture();
    return picture ? spanTogether(piecesOf(world, picture), pictures()) : undefined;
  });
  onCleanup(() => setPairedPicture(null));

  const menuLine = () => {
    const pick = menuFor();
    return pick && pick === picked() ? Math.max(...pick) : -1;
  };

  /** What a picture goes on: with lines left out of the list, only the words in it. */
  const spotsIn = (positions: number[]): WordSpan | WordSpan[] | null => {
    if (positions.length === 0) return null;
    return listed() ? wordRuns(positions) : { first: Math.min(...positions), last: Math.max(...positions) };
  };

  const pick = (span: WordSpan, menu: boolean) => {
    const positions = range(span).filter((position) => listed()?.has(position) ?? true);
    const word = words()[positions[0] ?? -1];
    if (!word) return;
    goTo(world, props.entity, word.start);
    const picture = pairedPicture();
    if (picture) return void showPictureWith(world, props.entity, words(), picture, spotsIn(positions)!, piecesOf(world, picture));
    editor.clearSelection();
    setCaptionWordSelection(props.entity, positions);
    setMenuFor(menu ? picked() : null);
  };
  const clickWord = (position: number, extend: boolean) => {
    const from = extend ? (pairedPicture() ? pairedSpan() : pickedSpan()) : null;
    pick({ first: Math.min(position, from?.first ?? position), last: Math.max(position, from?.last ?? position) }, true);
  };

  // A drag ends in a click on whatever holds both its ends, which isn't one to act on.
  let sweptJustNow = false;
  let sweep: AbortController | undefined;
  onCleanup(() => sweep?.abort());
  const startSweep = (down: PointerEvent & { currentTarget: HTMLElement }) => {
    sweptJustNow = false;
    if (down.button !== 0 || down.shiftKey || down.pointerType === "touch" || (down.target as Element).closest("button:not([data-word]), input")) return;
    const row = down.currentTarget;
    const from = wordNear(row, down.clientX, down.clientY);
    if (from === null) return;
    sweep?.abort();
    sweep = new AbortController();
    const { signal } = sweep;
    const stop = () => {
      sweep?.abort();
      setSwept(null);
    };
    document.addEventListener("pointermove", (event) => {
      if (event.pointerId !== down.pointerId) return;
      if (!swept() && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < 4) return;
      const to = wordNear(list, event.clientX, event.clientY);
      if (to === null) return;
      setMenuFor(null);
      setSwept({ first: Math.min(from, to), last: Math.max(from, to) });
      list.querySelector(`[data-word="${to}"]`)?.scrollIntoView({ block: "nearest" });
    }, { signal });
    document.addEventListener("pointerup", (event) => {
      if (event.pointerId !== down.pointerId) return;
      const span = swept();
      stop();
      if (!span) return;
      sweptJustNow = true;
      pick(span, true);
    }, { signal });
    document.addEventListener("pointercancel", stop, { signal });
  };

  const type = (position: number) => {
    setMenuFor(null);
    setTyping(position);
  };
  const typed = (position: number, text: string) => {
    setTyping(null);
    const current = transcript();
    const word = words()[position];
    const said = text.trim().replace(/\s+/g, " ");
    if (!current || !word || !said || said === word.text) return;
    commit(said.includes(" ") ? replaceWords(current, position, position + 1, said) : editWordText(current, word.segment, word.index, said), true);
    if (!said.includes(" ")) learnCaptionWord(word.text, said);
  };

  const checkNext = () => {
    const after = pickedSpan()?.last ?? -1;
    const next = unsure().find((word) => word.position > after) ?? unsure()[0];
    if (!next) return;
    setQuery("");
    setOnly(null);
    pick({ first: next.position, last: next.position }, false);
    queueMicrotask(() => list.querySelector(`[data-word="${next.position}"]`)?.scrollIntoView({ block: "center" }));
  };

  const put = (positions: Iterable<number>, asset: Asset, share?: number) => {
    const spots = spotsIn([...positions]);
    if (spots && !putPictureOnWords(world, props.entity, words(), spots, asset, share)) toast(t("Only pictures can go on words"));
    setMenuFor(null);
  };

  /** The word under the pointer, or the line: the part of it that has a picture, to swap that one. */
  const spotAt = (event: DragEvent, line: TranscriptRow): WordSpan => {
    const word = (event.target as Element).closest?.<HTMLElement>("[data-word]")?.dataset.word;
    if (word !== undefined) return { first: Number(word), last: Number(word) };
    return (!listed() && pictures().find((entry) => entry.first >= line.first && entry.first <= line.last)) || line;
  };
  const dragOver = (event: DragEvent, line: TranscriptRow) => {
    if (!event.dataTransfer?.types.some((kind) => DROPPABLE.includes(kind))) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    const spot = spotAt(event, line);
    if (over()?.first !== spot.first || over()?.last !== spot.last) setOver({ first: spot.first, last: spot.last });
  };
  const drop = async (event: DragEvent, line: TranscriptRow) => {
    const lib = library();
    const transfer = event.dataTransfer;
    if (!lib || !transfer?.types.some((kind) => DROPPABLE.includes(kind))) return;
    event.preventDefault();
    event.stopPropagation();
    setOver(null);
    // Read before the first await: the transfer is gone after.
    const span = spotAt(event, line);
    const picture = draggedLibraryPicture(transfer);
    const files = droppedFiles(event);
    try {
      if (picture) return put(range(span), await libraryPictureAsset(lib, picture), pictureShare(picture));
      const [asset] = await importFiles(lib, files.slice(0, 1), "");
      if (asset) put(range(span), asset);
    } catch (error) {
      toast.error(t("That picture couldn't be loaded"), { description: (error as Error).message });
    }
  };

  // A press anywhere but on the words puts the menu away; the words stay picked.
  createEffect(() => {
    if (!menuFor()) return;
    const press = (event: PointerEvent) => {
      if (!(event.target as Element).closest?.("[data-word-menu], [data-word], [data-slot=select-content], [data-slot=dropdown-menu-content]")) setMenuFor(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || (event.target as Element).closest?.("[data-slot=dropdown-menu-content], [data-slot=select-content], [data-slot=select-trigger][data-expanded]")) return;
      event.stopPropagation();
      setMenuFor(null);
    };
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("keydown", key, true);
    onCleanup(() => {
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("keydown", key, true);
    });
  });

  // Follows the video, unless the person is reading the list or working in it.
  createEffect(
    on(active, (line) => {
      if (!line || list.matches(":hover") || swept() || menuFor() || typing() !== null) return;
      const row = list.querySelector<HTMLElement>(`[data-line="${line.first}"]`);
      if (!row) return;
      if (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop - list.clientHeight / 3;
    }, { defer: true }),
  );

  // A line just typed in comes into view, above the writer.
  const [added, setAdded] = createSignal<number | null>(null);
  createEffect(() => {
    const at = added();
    const line = at !== null && shown().find((entry) => Math.abs(entry.start - at) < 0.05);
    if (!line) return;
    setAdded(null);
    queueMicrotask(() => list.querySelector(`[data-line="${line.first}"]`)?.scrollIntoView({ block: "nearest" }));
  });

  const isPicked = (position: number) => {
    if (swept()) return inSpan(swept(), position);
    const paired = pairedSpan();
    if (pairedPicture()) return !!paired && position >= paired.first && position <= paired.last;
    return picked()?.has(position) ?? false;
  };
  const inSpan = (span: WordSpan | null, position: number) => !!span && position >= span.first && position <= span.last;

  return (
    <>
      <Show
        when={pairing()}
        fallback={
          <>
            <Show when={!props.busy}>
              <CaptionButtons {...props} fresh={fromFile()} />
            </Show>
            <div class="mx-2 mb-1.5 flex shrink-0 items-center gap-1">
              <label class="flex h-7 min-w-0 flex-1 items-center gap-1 rounded-md bg-input pr-2 pl-1 focus-within:ring-1 focus-within:ring-ring">
                <Icon name="search" class="text-muted-foreground" />
                <Show when={onlyPerson()}>
                  {(person) => (
                    <button
                      type="button"
                      class="mr-1 flex h-5 max-w-32 shrink-0 items-center gap-1 rounded bg-foreground/10 pr-1 pl-1.5 text-xs text-foreground outline-none transition-colors hover:bg-foreground/15 focus-ring"
                      aria-label={`${person().name} · ${t("Clear")}`}
                      title={t("Clear")}
                      onClick={() => setOnly(null)}
                    >
                      <span class="min-w-0 truncate">{person().name}</span>
                      <XIcon class="size-3 shrink-0 text-muted-foreground" />
                    </button>
                  )}
                </Show>
                <input
                  type="text"
                  value={query()}
                  onInput={(event) => setQuery(event.currentTarget.value)}
                  onKeyDown={(event) => event.stopPropagation()}
                  placeholder={t("Search what's said")}
                  aria-label={t("Search what's said")}
                  autocomplete="off"
                  class="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
                />
              </label>
              <Show when={unsure().length > 0}>
                <button
                  type="button"
                  class="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-ring"
                  title={t("Go to the next word that might be misheard")}
                  onClick={checkNext}
                >
                  <span class="size-1.5 rounded-full bg-amber-400" />
                  {t("{count} to check", { count: unsure().length })}
                </button>
              </Show>
              <DropdownMenu placement="bottom-end">
                <DropdownMenuTrigger<typeof Button> ref={more} as={Button} size="icon-square" variant="ghost" class="size-7 text-muted-foreground hover:text-foreground" aria-label={t("More")} title={t("More")}>
                  <EllipsisIcon class="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuPortal>
                  {/* Handing the focus back to the button would close the voices as they open. */}
                  <DropdownMenuContent class="w-44" onCloseAutoFocus={(event) => voicesOpen() && event.preventDefault()}>
                    <Show when={voices.voices().length > 1}>
                      <DropdownMenuItem onSelect={() => setVoicesOpen(true)}>{t("Voices")}</DropdownMenuItem>
                    </Show>
                    <DropdownMenuItem onSelect={props.onRemove}>{t("Remove captions")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenu>
              <Popover open={voicesOpen()} onOpenChange={setVoicesOpen} anchorRef={() => more} placement="bottom-end">
                <PopoverPortal>
                  <PopoverContent class="max-h-80 w-64 overflow-y-auto rounded-lg p-1.5">
                    <VoiceList voices={{ ...voices, pick: pickVoice }} />
                  </PopoverContent>
                </PopoverPortal>
              </Popover>
            </div>
          </>
        }
      >
        {(asset) => (
          <div class="mx-2 mb-1.5 flex h-7 shrink-0 items-center gap-2" role="status">
            <Thumbnail asset={asset()} class="size-7" />
            <span class="min-w-0 flex-1 truncate text-foreground">{t("Pick the words for this picture")}</span>
            <Button variant="secondary" class="h-7" onClick={() => setPairedPicture(null)}>{t("Done")}</Button>
          </div>
        )}
      </Show>
      <div ref={list} class="relative min-h-0 flex-1 overflow-y-auto px-2 pb-2 [container-type:size]" onDragLeave={(event) => !list.contains(event.relatedTarget as Node | null) && setOver(null)}>
        <For
          each={shown()}
          fallback={<p class="px-6 pt-6 text-center text-muted-foreground">{query().trim() ? t("Nothing matches.") : transcript() ? t("Nobody speaks in this video.") : failure()}</p>}
        >
          {(line, index) => {
            const starting = createMemo(() => pictures().find((entry) => entry.first >= line.first && entry.first <= line.last));
            const picture = () => starting() ?? picturesOn(pictures(), line)[0];
            const person = createMemo(() => personOf(line));
            const takesOver = () => !!person() && (index() === 0 || personOf(shown()[index() - 1]) !== person());
            const time = () => (
              <button
                type="button"
                class="rounded text-xxs tabular-nums outline-none focus-ring"
                classList={{
                  "text-primary": active() === line,
                  "text-muted-foreground": active() !== line,
                  "text-left": people().length === 0,
                  "text-right": people().length > 0,
                  "opacity-0 group-hover/line:opacity-100 focus-visible:opacity-100": people().length > 0 && active() !== line,
                }}
                aria-label={[lineTime(line.start), person()?.name, line.text].filter(Boolean).join(" ")}
                onClick={() => pick(line, false)}
              >
                {lineTime(line.start)}
              </button>
            );
            const highlighted = () => active() === line || inSpan(line, (swept() ?? pickedSpan())?.first ?? -1);
            return (
              <div class="relative scroll-mb-12" classList={{ "mt-2": takesOver() && index() > 0 }} data-line={line.first}>
                <div
                  aria-current={active() === line ? "true" : undefined}
                  class="group/line relative grid select-none items-center gap-2 rounded-md py-0.5 pr-1 pl-2 transition-colors"
                  classList={{
                    "min-h-8.5 grid-cols-[2.25rem_minmax(0,1fr)_1.75rem]": people().length === 0,
                    "min-h-7.5 grid-cols-[4rem_minmax(0,1fr)_2.25rem_1.75rem]": people().length > 0,
                    "bg-accent": highlighted(),
                    "hover:bg-accent/60": !highlighted(),
                  }}
                  onPointerDown={startSweep}
                  onClick={(event) => {
                    if (!sweptJustNow && !(event.target as Element).closest("button, input")) pick(line, false);
                  }}
                  onDragOver={(event) => dragOver(event, line)}
                  onDrop={(event) => void drop(event, line)}
                >
                  <Show when={people().length > 0} fallback={time()}>
                    <span class="flex min-w-0 items-center [&>input]:max-w-full">
                      <Show when={takesOver() && person()}>
                        {(said) => (
                          <Show
                            when={naming() !== line.first}
                            fallback={
                              <WordInput
                                label={t("Name")}
                                text={said().name}
                                onDone={(text) => {
                                  setNaming(null);
                                  if (text.trim() !== said().name) voices.rename(said().voices, text);
                                }}
                                onCancel={() => setNaming(null)}
                              />
                            }
                          >
                            <SpeakerName
                              name={said().name}
                              on={onlyPerson() === said()}
                              active={active() === line}
                              onClick={() => setOnly(onlyPerson() === said() ? null : said().voices[0]!.speaker)}
                              onRename={() => setNaming(line.first)}
                            />
                          </Show>
                        )}
                      </Show>
                    </span>
                  </Show>
                  <p class="cursor-default leading-5 text-foreground">
                    <Index each={range(line)}>
                      {(position) => (
                        <Show when={words()[position()]}>
                          {(word) => (
                            <>
                              <Show
                                when={typing() !== position()}
                                fallback={<WordInput text={word().text} onDone={(text) => typed(position(), text)} onCancel={() => setTyping(null)} />}
                              >
                                <button
                                  type="button"
                                  tabIndex={-1}
                                  data-word={position()}
                                  title={word().unsure ? t("This word might be misheard") : undefined}
                                  class="-mx-[1.5px] rounded px-0.5 outline-none transition-colors focus-ring"
                                  classList={{
                                    "bg-primary text-primary-foreground": isPicked(position()),
                                    "bg-primary/40": inSpan(over(), position()),
                                    "hover:bg-foreground/10": !isPicked(position()),
                                    "rounded-none shadow-[inset_0_-1.5px_0_color-mix(in_srgb,var(--foreground)_35%,transparent)]": !isPicked(position()) && pictures().some((entry) => inSpan(entry, position()) && (entry.first > line.first || entry.last < line.last)),
                                    "underline decoration-amber-400 decoration-wavy underline-offset-3": !!word().unsure && !isPicked(position()),
                                  }}
                                  onClick={(event) => !sweptJustNow && clickWord(position(), event.shiftKey)}
                                  onDblClick={() => !pairedPicture() && type(position())}
                                  onKeyDown={(event) => {
                                    if (event.key !== "F2") return;
                                    event.preventDefault();
                                    type(position());
                                  }}
                                >
                                  {word().text}
                                </button>
                              </Show>{" "}
                            </>
                          )}
                        </Show>
                      )}
                    </Index>
                  </p>
                  <Show when={people().length > 0}>{time()}</Show>
                  <button
                    type="button"
                    class="grid size-7 place-items-center overflow-hidden rounded-md outline-none transition-colors hover:bg-secondary-hover focus-ring"
                    classList={{ "bg-accent": !!picture(), "text-muted-foreground/60 group-hover/line:text-foreground": !picture(), invisible: !!pairedPicture() }}
                    aria-label={picture() ? t("Change picture") : t("Add a picture")}
                    title={picture() ? t("Change picture") : t("Add a picture")}
                    data-word-menu
                    onClick={() => pick((!listed() && starting()) || line, true)}
                  >
                    <Show when={picture()?.asset} fallback={<ImagePlusIcon class="size-3.5" stroke-width={2} />}>
                      {(asset) => <Thumbnail asset={asset()} class="size-6" />}
                    </Show>
                  </button>
                </div>
                <Show when={inSpan(line, menuLine()) && pickedSpan()}>
                  {(span) => (
                    <WordMenu
                      several={(picked()?.size ?? 0) > 1}
                      picture={pictures().find((entry) => range(entry).some((position) => picked()?.has(position)))}
                      color={words()[span().first]?.style?.color}
                      pictureTarget={() => {
                        const positions = [...(picked() ?? [])];
                        return (asset, share) => put(positions, asset, share);
                      }}
                      onRemovePicture={() => {
                        if (listed()) takePicturesOffWords(world, props.entity, words(), wordRuns(picked() ?? []));
                        else removePictures(world, picturesOn(pictures(), span()).map((entry) => entry.entity));
                      }}
                      onColor={(color) => {
                        const current = transcript();
                        const indices = picked();
                        if (!current || !indices) return;
                        commit(restyleWords(current, indices, (style) => {
                          const { color: _, ...rest } = style ?? {};
                          const next = color === null ? rest : { ...rest, color };
                          return isStyledWord(next) ? next : undefined;
                        }));
                      }}
                      style={
                        <WordStyle
                          entity={props.entity}
                          words={words().filter((word) => picked()?.has(word.position))}
                          onChange={(restyle) => {
                            const current = transcript();
                            const indices = picked();
                            if (current && indices) commit(restyleWords(current, indices, restyle));
                          }}
                          onMore={() => {
                            setMenuFor(null);
                            showSetting("Typography");
                          }}
                        />
                      }
                      onRemove={() => {
                        const current = transcript();
                        const indices = picked();
                        if (!current || !indices) return;
                        clearCaptionWordSelection();
                        commit(removeWords(current, indices), true);
                      }}
                    />
                  )}
                </Show>
              </div>
            );
          }}
        </For>
        <Show when={lineWriterOpen()}>
          <div class="sticky -bottom-2 z-10 -mb-2 bg-background pt-1 pb-2">
            <LineWriter transcript={transcript() ?? []} offset={offset()} named={people().length > 0} onAdded={setAdded} />
          </div>
        </Show>
      </div>
    </>
  );
}

export function Thumbnail(props: { asset: Asset; class: string }) {
  const library = useLibrary();
  return (
    <span class={`grid shrink-0 place-items-center overflow-hidden rounded ${props.class}`}>
      <AssetThumbnail asset={props.asset} class="size-full" size={{ width: 32, height: 32 }} cache={library()?.cache} />
    </span>
  );
}

/** Who starts talking here. A click waits a moment to be sure it isn't the first of a double click. */
function SpeakerName(props: { name: string; on: boolean; active: boolean; onClick(): void; onRename(): void }) {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(waiting));
  return (
    <button
      type="button"
      aria-pressed={props.on}
      title={`${props.name} · ${t("Double-click to rename")}`}
      class="-ml-1 h-5.5 w-fit max-w-full truncate rounded px-1 text-left text-xs outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-ring"
      classList={{ "text-foreground": props.active, "text-muted-foreground": !props.active }}
      onClick={(event) => {
        clearTimeout(waiting);
        if (event.detail === 0) props.onClick();
        else if (event.detail === 1) waiting = setTimeout(props.onClick, 220);
      }}
      onDblClick={() => {
        clearTimeout(waiting);
        props.onRename();
      }}
      onKeyDown={(event) => {
        if (event.key !== "F2" && event.key !== "Enter") return;
        event.preventDefault();
        if (event.key === "F2") props.onRename();
        else props.onClick();
      }}
    >
      {props.name}
    </button>
  );
}

function WordInput(props: { label?: string; text: string; onDone(text: string): void; onCancel(): void }) {
  let input!: HTMLInputElement;
  const [text, setText] = createSignal(props.text);
  let left = false;
  const leave = (keep: boolean) => {
    if (left) return;
    left = true;
    if (keep) props.onDone(text());
    else props.onCancel();
  };
  onMount(() => {
    input.focus();
    input.select();
  });
  return (
    <input
      ref={input}
      value={text()}
      aria-label={props.label ?? t("Word")}
      autocomplete="off"
      class="-mx-0.5 h-5 rounded bg-input px-0.5 text-xs text-foreground outline-none ring-1 ring-ring field-sizing-content"
      onInput={(event) => setText(event.currentTarget.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") leave(true);
        if (event.key === "Escape") leave(false);
      }}
      onBlur={() => leave(true)}
    />
  );
}

const MENU_PAGES = [
  { id: "picture", label: msg("Picture") },
  { id: "color", label: msg("Color") },
  { id: "style", label: msg("Style") },
] as const;

function WordMenu(props: {
  several: boolean;
  picture: (WordPicture & WordSpan) | undefined;
  color: number | undefined;
  pictureTarget: PictureTarget;
  onRemovePicture(): void;
  /** Null for the captions' own. */
  onColor(color: number | null): void;
  style: JSX.Element;
  onRemove(): void;
}) {
  let menu!: HTMLDivElement;
  const [page, setPage] = createSignal<(typeof MENU_PAGES)[number]["id"]>("picture");
  onMount(() => requestAnimationFrame(() => menu.isConnected && menu.scrollIntoView({ block: "nearest" })));

  return (
    <div ref={menu} data-word-menu class="absolute top-full left-10 z-20 mt-1 mb-2 flex max-h-[calc(100cqh-4rem)] w-[min(21rem,calc(100%-2.75rem))] flex-col gap-2 rounded-lg bg-popover p-2 text-popover-foreground shadow-xl ring-1 ring-foreground/8">
      <div class="flex shrink-0 items-center gap-0.5">
        <For each={MENU_PAGES}>
          {(option) => (
            <button
              type="button"
              aria-pressed={page() === option.id}
              class="h-7 min-w-0 truncate rounded-md px-2.5 text-xs outline-none transition-colors focus-ring"
              classList={{ "bg-foreground/10 text-foreground": page() === option.id, "text-muted-foreground hover:text-foreground": page() !== option.id }}
              onClick={() => setPage(option.id)}
            >
              {t(option.label)}
            </button>
          )}
        </For>
        <button
          type="button"
          class="ml-auto grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-ring"
          aria-label={props.several ? t("Remove") : t("Remove word")}
          title={props.several ? t("Remove") : t("Remove word")}
          onClick={props.onRemove}
        >
          <TrashIcon class="size-3.5" />
        </button>
      </div>
      <Switch>
        <Match when={page() === "picture"}>
          <WordPicturePicker current={props.picture?.asset} target={props.pictureTarget} onRemove={props.onRemovePicture} />
        </Match>
        <Match when={page() === "color"}>
          <Colors value={props.color} onChange={props.onColor} />
        </Match>
        <Match when={page() === "style"}>{props.style}</Match>
      </Switch>
    </div>
  );
}

const SIZES = [
  { id: "small", label: msg("Small"), scale: 0.75 },
  { id: "normal", label: msg("Normal"), scale: 1 },
  { id: "large", label: msg("Large"), scale: 1.4 },
] as const;
const MOTIONS = [{ id: "none", label: msg("None") }, ...TEXT_MOTION_PRESETS.map((preset) => ({ id: preset.name as WordMotion, label: preset.label }))];

type Restyle = Parameters<typeof restyleWords>[2];

function WordStyle(props: { entity: Entity; words: ListedWord[]; onChange(restyle: Restyle): void; onMore(): void }) {
  const world = useWorld();
  const ownFont = useDerived(() => props.entity.get(TextStyle)?.fontFamily ?? "Inter");
  const ownSize = useDerived(() => props.entity.get(TextStyle)?.fontSize ?? 16);
  const ownWeight = useDerived(() => Number(props.entity.get(TextStyle)?.fontWeight ?? 400));
  /** What the picked words share; undefined when they differ. */
  const shared = <T,>(read: (style: Parameters<Restyle>[0]) => T): T | undefined => {
    const [first, ...rest] = props.words.map((word) => read(word.style));
    return rest.every((value) => value === first) ? first : undefined;
  };
  const sized = (scale: number) => Math.round(ownSize() * scale);
  const size = () => {
    const now = shared((style) => style?.text?.fontSize ?? ownSize());
    return SIZES.find((option) => sized(option.scale) === now)?.id ?? null;
  };
  const motion = () => {
    const now = shared(motionOf);
    return now === null ? "none" : (now ?? null);
  };
  // A memo: a new value, even the same one, redraws the open list and closes it.
  const font = createMemo(() => shared((style) => style?.text?.fontFamily ?? ownFont()) ?? ownFont());

  return (
    <div class="flex min-h-0 flex-col gap-1.5 overflow-y-auto p-0.5">
      <StyleRow label={t("Font")}>
        <FontSelect
          plain
          value={font()}
          weight={ownWeight}
          onChange={(next) => {
            if (next in WebFonts) void loadWebFont(world, next as keyof typeof WebFonts);
            props.onChange((style) => setWordText(style, next === ownFont() ? { fontFamily: undefined, fontWeight: undefined } : { fontFamily: next }));
          }}
        />
      </StyleRow>
      <StyleRow label={t("Size")}>
        <Segmented
          options={SIZES}
          value={size()}
          label={t("Size")}
          onChange={(id) => {
            const { scale } = SIZES.find((option) => option.id === id)!;
            props.onChange((style) => setWordText(style, { fontSize: scale === 1 ? undefined : sized(scale) }));
          }}
        />
      </StyleRow>
      <StyleRow label={t("Motion")}>
        <Segmented
          options={MOTIONS}
          value={motion()}
          label={t("Motion")}
          onChange={(id) => {
            const preset = TEXT_MOTION_PRESETS.find((option) => option.name === id);
            props.onChange(moveWord(world, props.entity, id === "none" ? null : (id as WordMotion), preset?.duration ?? 0));
            // A word that pops in is still too small to see on its first frame.
            const [word] = props.words;
            if (word && preset) goTo(world, props.entity, Math.min(word.start + preset.duration, (word.start + word.end) / 2));
          }}
        />
      </StyleRow>
      <button type="button" class="ml-20 h-6 w-fit shrink-0 rounded-md text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-ring" onClick={props.onMore}>
        {t("All settings")}
      </button>
    </div>
  );
}

const StyleRow = (props: { label: string; children: JSX.Element }) => (
  <div class="grid shrink-0 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2 text-xs">
    <span class="truncate pl-1.5 text-muted-foreground">{props.label}</span>
    {props.children}
  </div>
);

/** The picture some words have, with the way to take it off. */
export function PictureRow(props: { picture: WordPicture; onRemove(): void; children?: JSX.Element }) {
  return (
    <div class="flex h-9 shrink-0 items-center gap-2 rounded-md bg-input pr-1 pl-1.5 text-xs">
      <Thumbnail asset={props.picture.asset} class="size-6.5" />
      <span class="min-w-0 flex-1 truncate">{assetName(props.picture.asset).replace(/\.[^.]+$/, "")}</span>
      {props.children}
      <button type="button" class="h-7 shrink-0 rounded-md px-2 text-muted-foreground outline-none transition-colors hover:text-foreground focus-ring" onClick={props.onRemove}>
        {t("Remove picture")}
      </button>
    </div>
  );
}

function Colors(props: { value: number | undefined; onChange(color: number | null): void }) {
  const swatch = "relative grid aspect-square w-full cursor-pointer place-items-center overflow-hidden rounded-md outline-none inset-ring-1 inset-ring-foreground/15 focus-ring";
  const on = "ring-2 ring-primary ring-offset-2 ring-offset-popover";
  const own = () => props.value !== undefined && !LINE_COLORS.some((entry) => parseColor(entry.color) === props.value);
  return (
    <div class="grid shrink-0 grid-cols-8 gap-2 p-1" role="radiogroup" aria-label={t("Color")}>
      <button
        type="button"
        role="radio"
        aria-checked={props.value === undefined}
        aria-label={t("Same as captions")}
        title={t("Same as captions")}
        class={`${swatch} bg-input text-xs font-semibold text-muted-foreground`}
        classList={{ [on]: props.value === undefined }}
        onClick={() => props.onChange(null)}
      >
        Aa
      </button>
      <For each={LINE_COLORS}>
        {(entry) => (
          <button
            type="button"
            role="radio"
            aria-checked={parseColor(entry.color) === props.value}
            aria-label={t(entry.label)}
            title={t(entry.label)}
            class={swatch}
            classList={{ [on]: parseColor(entry.color) === props.value }}
            style={{ "background-color": entry.color }}
            onClick={() => props.onChange(parseColor(entry.color))}
          />
        )}
      </For>
      <label
        title={t("Custom color")}
        class={swatch}
        classList={{ [on]: own() }}
        style={{ background: own() ? colorToHex(props.value!) : "conic-gradient(from 180deg, #E5484F, #C48A22, #3A9558, #2A8498, #5A5EC4, #A84A8E, #E5484F)" }}
      >
        <input type="color" aria-label={t("Custom color")} class="absolute inset-0 size-full cursor-pointer opacity-0" value={colorToHex(props.value ?? 0xffffff)} onInput={(event) => props.onChange(parseColor(event.currentTarget.value))} />
      </label>
    </div>
  );
}
