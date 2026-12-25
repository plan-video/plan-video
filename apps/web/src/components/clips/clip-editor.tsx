/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import Check from "lucide-solid/icons/check";
import Gauge from "lucide-solid/icons/gauge";
import Redo2 from "lucide-solid/icons/redo-2";
import Scissors from "lucide-solid/icons/scissors";
import SplitIcon from "lucide-solid/icons/square-axis-vertical";
import Undo2 from "lucide-solid/icons/undo-2";
import Volume1 from "lucide-solid/icons/volume-1";
import Volume2 from "lucide-solid/icons/volume-2";
import VolumeX from "lucide-solid/icons/volume-x";
import LetterT from "lucide-solid/icons/letter-t";
import ZoomIn from "lucide-solid/icons/zoom-in";
import ZoomOut from "lucide-solid/icons/zoom-out";
import { Show, createEffect, createMemo, createResource, createSignal, on, onCleanup, onMount, type JSX, type Resource } from "solid-js";

import { NetworkPreviewPicker, PreviewScreen, inPhone } from "@/components/canvas/network-preview";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { Segmented } from "@/components/publish/controls";
import { clipExportSettings } from "@/components/sidebar-right/inspector/export-templates";
import { handOffWords } from "@/components/publish/handoff";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "somoto";
import { appRoute } from "@/hooks/use-project-route";
import { track } from "@/lib/analytics";
import { clipLook } from "@/lib/clip-analytics";
import { cx } from "@/lib/cva";
import { captionTracksFor, chooseCaptionTracks, rememberCaptionTracks, rememberedCaptionTracks, toggledTracks } from "@/lib/caption-track";
import { voiceLevels, quietVoices } from "@/lib/caption-voices";
import type { TimeRange } from "@/lib/caption-edit";
import { audioPeaks, audioTrackNames, extractSpeechWav } from "@/lib/clip-audio";
import {
  clipCuts,
  clipLength,
  cutAt,
  editPoints,
  liveSplits,
  pieceAt,
  resizedCuts,
  toBroadcast,
  toClipTime,
  withCuts,
  type Cut,
} from "@/lib/clip-cuts";
import { CHAT_BOX_LEFT_MOST, chatLookOf } from "@/lib/clip-chat-messages";
import { layoutAt } from "@/lib/clip-layouts";
import { postLayout } from "@/lib/post-builder";
import { KILL_SIZE, clipKills, clipTimeline, clock, bringTrackBack, captionTracksOf, putTrackHeard, setTrackAside, type TrackHeard, hookMotionOf, hookVolumeOf, hookYOf, insideClip, killPlace, placeCaptionWords, restoreTimeline, soundOf, trimmed, type ClipEdit, type ClipTimeline } from "@/lib/clip-studio";
import { preferredLayout, styledLook, type ClipLook } from "@/lib/clip-templates";
import { needsVideo } from "@/lib/clip-uploads";
import { findStreamLook, warmFacecamFinder } from "@/lib/facecam-find";
import { msg, t } from "@/lib/i18n";
import { NETWORK_PREVIEWS, previewBounds } from "@/lib/network-previews";
import { clipsWatermarked } from "@/lib/paid-tools";
import { snapToSpeech } from "@/lib/speech-timing";
import { CaptionsRanOut, transcribeAudio } from "@/lib/transcribe";
import { LAYOUT_HEIGHT, LAYOUT_WIDTH, type Box, type CropId } from "@/lib/stream-layouts";
import { offerCleanExports, watermarkFont } from "@/lib/watermark";
import type { MarkSide } from "@/projects";
import { PICTURE_SIZE, bakedImagesKey, pictureStyleOf } from "@/lib/clip-pictures";
import { TAG_SIZE, clipTagOf } from "@/lib/clip-tag";
import { TEXT_SIZE } from "@/lib/clip-texts";
import { handPostVideo } from "@/projects/post-export";
import { isInputTarget } from "@/utils";
import { SliderRow } from "@/components/ui/slider-row";
import { unwrap } from "solid-js/store";

import { clipProject, downloadClip, downloadOriginal } from "./clip-actions";
import { CHAT_BOX, CHAT_STACK, KILLFEED_ID, TAG_ID, TEXT_BOX, killAnchor, captionLook, captionsDrawn, drawClip, drawClipChats, drawClipImages, drawClipTag, hookDrawn, hookLook, pictureAt, pictureCorner, textLook, useFont } from "./clip-canvas";
import { addTextAt, editingText, setEditingText } from "./clip-text-tab";
import { openExtension, openedExtension } from "./clip-extensions";
import { firstLook } from "./first-look";
import { TAG_EXTENSION, tagPanelOpen } from "./clip-tag-tab";
import { playHookSounds } from "./hook-sounds";
import { playEffects, stopEffects } from "./effect-sounds";
import { CHAT_EXTENSION } from "./clip-chat-tab";
import { useMusicPreview } from "./clip-audio-tab";
import { useCleanPreview } from "./clean-sound";
import { useMovingVideos } from "./moving-pictures";
import { ClipInspector, captionDrag, inspectorTab, showInspectorTab } from "./clip-inspector";
import { Virality } from "./virality";
import { editingPicture, setEditingPicture } from "./picture-style";
import { templateForNewClips } from "./clip-templates";
import { drawClipKills } from "./clip-killfeed";
import { KILLFEED_EXTENSION } from "./clip-killfeed-tab";
import { clipFramesAt, clipMedia, clipPlay, clipProxy, clipStrip, type ClipPlay } from "./clip-media";
import { StoryboardThumb } from "./clip-list";
import { CropEditor } from "./crop-editor";
import { LayoutStrip } from "./clip-layout-strip";
import { FRAME, TrimBar, type ClipPeaks, type TrimBarApi } from "./trim-bar";
import { ClipLanes, ClipMarks, KillPins } from "./clip-lanes";

import type { StreamVideo } from "@/lib/stream-clips";

type Busy = { kind: "schedule" | "download"; progress: number | null };

/** What the page header shows and does for the open clip. */
export type ClipActions = {
  clip: string;
  busy(): Busy | null;
  busyText(): string;
  cancel(): void;
  schedule(): void;
  download(): void;
  downloadOriginal(): void;
};

type ClipEditorProps = {
  video: StreamVideo;
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** Puts a template's look on every clip of the stream. */
  everyClip(look: ClipLook): void;
  /** `gone` is the editor's own actions, cleared as it closes. */
  onActions(actions: ClipActions | null, gone?: ClipActions): void;
  onBack(): void;
  /** Over the preview of a project without a video yet: the ways to give it one. */
  empty?: JSX.Element;
};

type Stage = "preview" | "crop";
const STAGES: { id: Stage; label: string }[] = [
  { id: "preview", label: msg("Preview") },
  { id: "crop", label: msg("Crops") },
];
const [stage, setStage] = createSignal<Stage>("preview");
const CUT = msg({ message: "Cut", context: "take a part out of a video" });
const [networkPreview, setNetworkPreview] = createSignal<string | null>(null);
/** The preview's loudness, kept from clip to clip. */
const [volume, setVolume] = createSignal(1);
const [muted, setMuted] = createSignal(false);
const silent = () => muted() || volume() === 0;
const SPEEDS = [0.5, 1, 1.5, 2];
/** How fast the preview plays; the made clip always plays at its own speed. */
const [speed, setSpeed] = createSignal(1);
const CLIP = { x: 0, y: 0, width: 9, height: 16 };
const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
const ZOOM_STEP = 1.5;
/** One glyph size across the timeline toolbar: `Icon` draws its glyph at 70% of its box. */
const GLYPH = "size-[15px]";
const TOOL = "gap-1.5 pr-2.5 pl-2 max-md:w-7 max-md:px-0";

/** The source's width beside the 9:16 result at the same height, both fitting the stage. */
const CROP_WIDTH = "min(calc((100cqw - 1rem) * 256 / 337), calc(100cqh * 16 / 9))";

/** The value once there is one, without suspending or throwing. */
const settled = <T,>(resource: Resource<T>): T | undefined =>
  resource.state === "ready" || resource.state === "refreshing" ? resource.latest : undefined;

/** On Free and in the demo: the offer that makes clips export clean. Phones show it in the page header, where there's room. */
export function RemoveWatermark(props: { class?: string }) {
  return (
    <Show when={clipsWatermarked()}>
      <button
        type="button"
        class={`flex h-7 shrink-0 items-center rounded-md px-2 text-xs font-medium text-muted-foreground outline-none press hover:bg-accent hover:text-foreground focus-ring ${props.class ?? ""}`}
        onClick={offerCleanExports}
      >
        {t("Remove watermark")}
      </button>
    </Show>
  );
}

export function ClipEditor(props: ClipEditorProps) {
  const navigate = useNavigate();
  let canvas!: HTMLCanvasElement;
  let player!: HTMLVideoElement;
  let low!: HTMLVideoElement;
  const [time, setTime] = createSignal(0);
  const [playing, setPlaying] = createSignal(false);
  const [finding, setFinding] = createSignal(false);
  const [busy, setBusy] = createSignal<Busy | null>(null);
  /** Broadcast seconds dragged out on the frames. */
  const [selection, setSelection] = createSignal<Cut | null>(null);
  /** A change made by hand rather than by looking or listening. */
  const edit = (change: (clip: ClipEdit) => void) =>
    props.update((clip) => {
      change(clip);
      clip.edited = true;
    });
  const splits = () => props.clip.splits ?? [];
  const setSplits = (next: number[]) =>
    edit((clip) => {
      if (next.length) clip.splits = [...next];
      else delete clip.splits;
    });
  const shownSplits = createMemo(() => liveSplits(props.clip, splits()));
  const [bar, setBar] = createSignal<TrimBarApi>();
  let work: AbortController | null = null;
  onCleanup(() => work?.abort());

  const length = () => clipLength(props.clip);
  // Opening another clip lets go of this one's downloads, so they don't hold up the next.
  const shut = new AbortController();
  onCleanup(() => shut.abort());
  /** A project without a video: everything put on the clip can be set up, and nothing plays. The editor opens afresh once it has one. */
  const empty = needsVideo(props.video, props.clip);
  const opening = () => !empty && { id: props.clip.id, start: props.clip.range.start, end: props.clip.range.end };
  const [fetched, { refetch: fetchMediaAgain }] = createResource(opening, () => clipMedia(props.video, props.clip, shut.signal));
  const [fetchedPlay, { refetch: fetchPlayAgain }] = createResource(opening, () => clipPlay(props.video, props.clip, shut.signal));
  const fetchAgain = () => {
    void fetchMediaAgain();
    void fetchPlayAgain();
  };
  // Never read the resources directly: on a fresh load that suspends the whole page onto the
  // full-screen loader until the video arrives, and a failed fetch takes the page down.
  const media = () => settled(fetched);
  /** The file once it's in; until then the server's copy, which plays long before a big file has arrived. */
  const playable = () => media() ?? settled(fetchedPlay);
  const source = createMemo<string | undefined>((was) => {
    const file = media()?.url;
    const early = settled(fetchedPlay)?.url;
    // The file takes over at a pause: changing the player's source stalls it a moment.
    if (file && was === early && early !== file && playing()) return was;
    return file ?? early;
  });
  /** From the file taking over until its frame is in place, the preview keeps the last frame rather than going black. */
  const [handingOver, setHandingOver] = createSignal(false);
  createEffect(on(source, (now, was) => setHandingOver(!!was && was !== now && was === settled(fetchedPlay)?.url && now === media()?.url), { defer: true }));
  const [loadedUrl, setLoadedUrl] = createSignal<string | null>(null);
  // Worked out, never reset: an effect held back by a suspended page would otherwise run after the
  // video loaded and leave the preview black until a reload.
  const ready = () => !!source() && loadedUrl() === source();
  /** A clip opened for the first time shows nothing until its facecam is found, so its layout never jumps. */
  const framing = () => !!playable() && !props.clip.looked;
  // Not `fetched.error`: that keeps the last failure while "Try again" fetches.
  const failed = () => fetched.state === "errored" && fetchedPlay.state !== "ready";
  const [fetchedStrip] = createResource(
    () => media() && { id: props.clip.id },
    () => clipStrip(props.video, props.clip).catch(() => []),
  );
  const strip = () => settled(fetchedStrip);
  // Fetched once the full picture is in, so it never slows the clip opening.
  const [fetchedLow] = createResource(
    () => media() && { id: props.clip.id },
    () => clipProxy(props.video, props.clip, shut.signal).catch(() => null),
  );
  const lowMedia = () => settled(fetchedLow) ?? null;
  const [lowReady, setLowReady] = createSignal(false);
  const [fetchedPeaks] = createResource(
    () => media() && { id: props.clip.id, media: media()! },
    async ({ media: loaded }): Promise<ClipPeaks | null> => {
      const { start, end } = props.clip.range;
      const read = await audioPeaks(loaded.file, loaded.at(start), loaded.at(end)).catch(() => null);
      return read && { values: read.peaks, perSecond: read.perSecond, from: start + read.mediaStart - loaded.at(start) };
    },
  );
  const [drawnKills] = createResource(
    () => JSON.stringify(clipKills(props.clip)),
    () => drawClipKills(props.clip).catch(() => []),
  );
  const [drawnImages] = createResource(
    () => [bakedImagesKey(props.clip.images ?? []), ...(props.clip.texts ?? []).flatMap((text) => (text.picture ? [text.picture.id] : []))].join() || null,
    () => drawClipImages(props.clip),
  );
  const videoFrames = useMovingVideos({ clip: () => props.clip, time, playing, speed, volume: () => (silent() ? 0 : volume()) });
  const [drawnTag] = createResource(
    () => props.clip.tag?.on && JSON.stringify([props.clip.tag, props.clip.video?.channel ?? props.video.channel, props.clip.video?.source ?? props.video.source]),
    () => drawClipTag(props.clip, props.video).catch(() => null),
  );
  const [drawnChats] = createResource(
    () => props.clip.chats?.length && JSON.stringify([props.clip.chatLook, props.clip.chats.map((chat) => [chat.id, chat.text])]),
    () => drawClipChats(props.clip),
  );

  /** A plain copy of the clip, made once per edit: drawing reads it every frame, and the store is slow to read. */
  const stillWords = createMemo((): ClipEdit["words"] => JSON.parse(JSON.stringify(props.clip.words)));
  const still = createMemo((): ClipEdit => ({ ...JSON.parse(JSON.stringify({ ...props.clip, words: [] })), words: stillWords() }));

  /** The corner across from corner `n` (0 top left, then clockwise). */
  const oppositeCorner = (box: Box, n: number) => ({ x: n === 1 || n === 2 ? box.x : box.x + box.width, y: n >= 2 ? box.y : box.y + box.height });

  /** The box outlined in the preview: the caption picture being styled, else the tag while its settings are open. */
  const selectedBox = () =>
    editingPicture() ??
    (editingText() ? TEXT_BOX + editingText() : null) ??
    (tagPanelOpen() && props.clip.tag?.on ? TAG_ID : null) ??
    (inspectorTab() === "extras" && openedExtension() === KILLFEED_EXTENSION && props.clip.killfeed?.on ? KILLFEED_ID : null);

  /** The corner the preview last put the mark in, for the export to match. */
  let markSide: MarkSide = "right";
  const draw = () => {
    const ctx = canvas?.getContext("2d");
    if (!ctx || handingOver()) return;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(canvas.clientWidth * ratio);
    if (!width) return;
    if (canvas.width !== width) {
      canvas.width = width;
      canvas.height = Math.round((width * 16) / 9);
    }
    const side = drawClip(ctx, still(), time(), width, shown(), settled(drawnKills), ((props.clip.images?.length || props.clip.texts?.some((text) => text.picture)) && settled(drawnImages)) || undefined, selectedBox(), (props.clip.tag?.on && settled(drawnTag)) || null, (props.clip.chats?.length && settled(drawnChats)) || null, !playing(), clipsWatermarked(), outlinedBox());
    if (side) markSide = side;
  };

  // Drawn at most once a frame, from the copy, however fast the playhead moves.
  let painting = 0;
  onCleanup(() => cancelAnimationFrame(painting));
  const paint = () => {
    if (!painting)
      painting = requestAnimationFrame(() => {
        painting = 0;
        draw();
      });
  };
  createEffect(() => {
    still();
    time();
    ready();
    handingOver();
    settled(drawnKills);
    settled(drawnImages);
    videoFrames();
    settled(drawnTag);
    settled(drawnChats);
    selectedBox();
    outlinedBox();
    playing();
    clipsWatermarked();
    paint();
  });
  onMount(() => void watermarkFont().then(paint));

  onMount(() => {
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    onCleanup(() => observer.disconnect());
  });
  createEffect(() => useFont(captionLook(props.clip), draw));
  createEffect(() => useFont(hookLook(props.clip), draw));
  createEffect(() => {
    for (const text of props.clip.texts ?? []) useFont(textLook(text), draw);
  });

  // A caption picture in the preview opens to be styled and drags to move; its middle snaps to the frame's.
  // Once open, its corners drag to resize it around its middle.
  let dragged: { id: string; dx: number; dy: number } | null = null;
  let resized: { id: string; middle: { x: number; y: number }; pivot: { x: number; y: number }; from: number; size: number; corner: number; box: Box } | null = null;
  /** The caption being dragged up or down: from the pointer to its middle, and where it snaps back to the rest (all of them: to Auto). */
  let movedCaptions: { dy: number; snap: number | null; one: { from: number; to: number; y: number | undefined } | null } | null = null;
  /** The hook being dragged up or down: from the pointer to its middle, and the middle Auto gives it to snap back to. */
  let movedHook: { dy: number; auto: number } | null = null;
  /** The floating cam being dragged: from the pointer to its middle, its size, and the layout's own middle it snaps back to. */
  let movedCam: { crop: "facecam" | "facecam2"; dx: number; dy: number; size: Box; home: { x: number; y: number } } | null = null;
  let grabbed = false;
  /** What was last grabbed on the clip, for Delete/Backspace to remove; a click anywhere else lets go. */
  const [chosenBox, setChosenBox] = createSignal<string | null>(null);
  onMount(() => {
    const letGo = (event: PointerEvent) => event.target !== canvas && setChosenBox(null);
    document.addEventListener("pointerdown", letGo, true);
    onCleanup(() => document.removeEventListener("pointerdown", letGo, true));
  });
  /** The selected box, outlined with its corners to pull; a text only once grabbed in the preview, until a click elsewhere. */
  const outlinedBox = () => {
    const id = selectedBox();
    return id?.startsWith(TEXT_BOX) && id !== chosenBox() ? null : id;
  };
  const removeChosenBox = () => {
    const id = chosenBox();
    setChosenBox(null);
    // Its kills go one at a time, in the Killfeed panel or on the timeline.
    if (!id || id === KILLFEED_ID || id === CHAT_STACK) return;
    if (editingPicture() === id) setEditingPicture(null);
    if (TEXT_BOX + editingText() === id) setEditingText(null);
    const before = structuredClone(unwrap({ tag: props.clip.tag, chats: props.clip.chats, images: props.clip.images, texts: props.clip.texts }));
    edit((clip) => {
      if (id === TAG_ID) clip.tag = { ...clipTagOf(clip.tag), on: false };
      else if (id.startsWith(CHAT_BOX)) clip.chats = clip.chats?.filter((entry) => CHAT_BOX + entry.id !== id);
      else if (id.startsWith(TEXT_BOX)) clip.texts = clip.texts?.filter((entry) => TEXT_BOX + entry.id !== id);
      else clip.images = clip.images?.filter((entry) => entry.id !== id);
    });
    const restore = () =>
      edit((clip) => {
        if (id === TAG_ID) clip.tag = before.tag;
        else if (id.startsWith(CHAT_BOX)) clip.chats = before.chats;
        else if (id.startsWith(TEXT_BOX)) clip.texts = before.texts;
        else clip.images = before.images;
      });
    toast(id === TAG_ID ? t("Channel tag removed") : id.startsWith(CHAT_BOX) ? t("Message removed") : id.startsWith(TEXT_BOX) ? t("Text removed") : t("Picture removed"), { action: { label: t("Undo"), onClick: restore } });
  };
  const layoutPoint = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) / rect.width) * LAYOUT_WIDTH, y: ((event.clientY - rect.top) / rect.height) * LAYOUT_HEIGHT };
  };
  /** A corner of the open picture or tag under the pointer, with a finger's width of room. */
  const cornerAt = (ctx: CanvasRenderingContext2D, at: { x: number; y: number }) => {
    const id = outlinedBox();
    const reach = (12 * LAYOUT_WIDTH) / Math.max(1, canvas.getBoundingClientRect().width);
    return id ? pictureCorner(ctx, id, at.x, at.y, reach) : null;
  };
  /** The floating cam under the pointer in the layout playing now, with where that layout puts it by itself. */
  const camAt = (at: { x: number; y: number }) => {
    if (!player?.videoWidth) return null;
    const size = { width: player.videoWidth, height: player.videoHeight };
    const layout = layoutAt(props.clip, playhead());
    const floating = (slot: { crop: CropId; float?: boolean; blur?: number }) => !!slot.float && !slot.blur && (slot.crop === "facecam" || slot.crop === "facecam2");
    const slot = postLayout(layout, size, props.clip.crops, props.clip.picture, props.clip.camSpots)
      .slots.filter(floating)
      .findLast(({ box }) => at.x >= box.x && at.x <= box.x + box.width && at.y >= box.y && at.y <= box.y + box.height);
    if (!slot) return null;
    const home = postLayout(layout, size, props.clip.crops, props.clip.picture).slots.find((entry) => floating(entry) && entry.crop === slot.crop)!.box;
    return { crop: slot.crop as "facecam" | "facecam2", box: slot.box, home: { x: home.x + home.width / 2, y: home.y + home.height / 2 } };
  };
  /** Over the captions, with a little room around the words. */
  const nearCaptions = (box: Box, at: { x: number; y: number }) => at.x >= box.x - 24 && at.x <= box.x + box.width + 24 && at.y >= box.y - 24 && at.y <= box.y + box.height + 24;
  const hold = (event: PointerEvent) => {
    if (!canvas.isConnected) return;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Chrome throws when the pointer is already up; the drag then just doesn't hold.
    }
  };
  const grabPicture = (event: PointerEvent) => {
    const ctx = canvas.getContext("2d");
    if (!ctx || event.button !== 0) return;
    const at = layoutPoint(event);
    const id = outlinedBox();
    const corner = cornerAt(ctx, at);
    if (id && corner) {
      grabbed = true;
      setChosenBox(id);
      const { box } = corner;
      const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      if (id === KILLFEED_ID) {
        // Grows from the middle of its top, where it hangs from.
        const pivot = killAnchor(ctx) ?? { x: box.x + box.width / 2, y: box.y };
        resized = { id, middle: pivot, pivot, from: Math.max(1, Math.hypot(at.x - pivot.x, at.y - pivot.y)), size: killPlace(props.clip).size, corner: corner.corner, box };
        hold(event);
        return;
      }
      const size =
        id === TAG_ID
          ? clipTagOf(props.clip.tag).size
          : id.startsWith(TEXT_BOX)
            ? (props.clip.texts?.find((entry) => TEXT_BOX + entry.id === id)?.size ?? TEXT_SIZE.first)
            : pictureStyleOf(props.clip.images?.find((entry) => entry.id === id)?.style).size;
      // A tag scales from the corner across from the one pulled; a picture from its middle.
      const pivot = id === TAG_ID ? oppositeCorner(box, corner.corner) : middle;
      resized = { id, middle, pivot, from: Math.max(1, Math.hypot(at.x - pivot.x, at.y - pivot.y)), size, corner: corner.corner, box };
      hold(event);
      return;
    }
    const hit = pictureAt(ctx, at.x, at.y);
    if (!hit) {
      setChosenBox(null);
      setEditingPicture(null);
      const hook = hookDrawn(ctx);
      if (hook && nearCaptions(hook.box, at)) {
        grabbed = true;
        showInspectorTab("hook");
        movedHook = { dy: at.y - (hook.box.y + hook.box.height / 2), auto: hook.auto };
        hold(event);
        return;
      }
      const { caption, auto } = captionsDrawn(ctx);
      if (!caption || !nearCaptions(caption.box, at)) {
        const cam = camAt(at);
        if (!cam) return;
        grabbed = true;
        showInspectorTab("layout");
        movedCam = { crop: cam.crop, dx: at.x - (cam.box.x + cam.box.width / 2), dy: at.y - (cam.box.y + cam.box.height / 2), size: cam.box, home: cam.home };
        hold(event);
        return;
      }
      grabbed = true;
      showInspectorTab("captions");
      // One already moved on its own keeps moving on its own.
      const one = captionDrag() === "one" || caption.own !== undefined;
      movedCaptions = { dy: at.y - (caption.box.y + caption.box.height / 2), snap: one ? caption.shared : auto, one: one ? { from: caption.from, to: caption.to, y: caption.own } : null };
      hold(event);
      return;
    }
    grabbed = true;
    setChosenBox(hit.id);
    if (hit.id.startsWith(TEXT_BOX)) {
      showInspectorTab("text");
      const text = props.clip.texts?.find((entry) => TEXT_BOX + entry.id === hit.id);
      setEditingText(text?.id ?? null);
      // From the text's own middle: a left or right align draws its words off it.
      dragged = { id: hit.id, dx: at.x - (text?.x ?? 0.5) * LAYOUT_WIDTH, dy: at.y - (text?.y ?? 0.5) * LAYOUT_HEIGHT };
      hold(event);
      return;
    }
    if (hit.id === KILLFEED_ID) {
      showInspectorTab("extras");
      openExtension(KILLFEED_EXTENSION);
      const anchor = killAnchor(ctx) ?? { x: hit.box.x + hit.box.width / 2, y: hit.box.y };
      dragged = { id: hit.id, dx: at.x - anchor.x, dy: at.y - anchor.y };
      hold(event);
      return;
    }
    if (hit.id === TAG_ID || hit.id.startsWith(CHAT_BOX)) {
      showInspectorTab("extras");
      openExtension(hit.id === TAG_ID ? TAG_EXTENSION : CHAT_EXTENSION);
      const { box } = chatLookOf(props.clip);
      // The chat box moves by its left edge and bottom, wherever its messages happen to be.
      if (hit.id === CHAT_STACK) dragged = { id: hit.id, dx: at.x - box.x * LAYOUT_WIDTH, dy: at.y - box.y * LAYOUT_HEIGHT };
      else dragged = { id: hit.id, dx: at.x - (hit.box.x + hit.box.width / 2), dy: at.y - (hit.box.y + hit.box.height / 2) };
      hold(event);
      return;
    }
    showInspectorTab(props.clip.images?.find((image) => image.id === hit.id)?.on === "free" ? "media" : "captions");
    setEditingPicture(hit.id);
    dragged = { id: hit.id, dx: at.x - (hit.box.x + hit.box.width / 2), dy: at.y - (hit.box.y + hit.box.height / 2) };
    hold(event);
  };
  const movePicture = (event: PointerEvent) => {
    const at = layoutPoint(event);
    if (resized?.id === KILLFEED_ID) {
      const { pivot, from, size } = resized;
      const next = Math.round(Math.min(KILL_SIZE.max, Math.max(KILL_SIZE.min, (size * Math.hypot(at.x - pivot.x, at.y - pivot.y)) / from)) * 20) / 20;
      const x = Math.round((pivot.x / LAYOUT_WIDTH) * 1000) / 1000;
      const y = Math.round((pivot.y / LAYOUT_HEIGHT) * 1000) / 1000;
      const place = killPlace(props.clip);
      if (place.size !== next || place.x !== x || place.y !== y)
        edit((clip) => {
          if (clip.killfeed) Object.assign(clip.killfeed, { size: next, x, y });
        });
      return;
    }
    if (resized) {
      const { id, middle, pivot, from, size, corner, box } = resized;
      const range = id === TAG_ID ? TAG_SIZE : id.startsWith(TEXT_BOX) ? { min: TEXT_SIZE.least, max: TEXT_SIZE.most } : PICTURE_SIZE;
      const next = Math.round(Math.min(range.max, Math.max(range.min, (size * Math.hypot(at.x - pivot.x, at.y - pivot.y)) / from)));
      // Pinned where it is, so it grows from its middle rather than from its place above the captions.
      const x = Math.round((middle.x / LAYOUT_WIDTH) * 1000) / 1000;
      const y = Math.round((middle.y / LAYOUT_HEIGHT) * 1000) / 1000;
      edit((clip) => {
        if (id === TAG_ID) {
          // A tag often sits against an edge: the corner across from the one pulled stays put.
          const grown = next / size;
          const right = corner === 1 || corner === 2;
          const bottom = corner >= 2;
          const anchor = pivot;
          const tagX = Math.round(((anchor.x + ((right ? 1 : -1) * box.width * grown) / 2) / LAYOUT_WIDTH) * 1000) / 1000;
          const tagY = Math.round(((anchor.y + ((bottom ? 1 : -1) * box.height * grown) / 2) / LAYOUT_HEIGHT) * 1000) / 1000;
          const tag = clipTagOf(clip.tag);
          if (tag.size !== next || tag.x !== tagX || tag.y !== tagY) clip.tag = { ...tag, size: next, x: tagX, y: tagY };
          return;
        }
        if (id.startsWith(TEXT_BOX)) {
          const text = clip.texts?.find((entry) => TEXT_BOX + entry.id === id);
          if (text && text.size !== next) text.size = next;
          return;
        }
        const image = clip.images?.find((entry) => entry.id === id);
        const style = image && pictureStyleOf(image.style);
        if (image && style && (style.size !== next || style.x !== x || style.y !== y)) image.style = { ...style, size: next, x, y };
      });
      return;
    }
    if (movedCam) {
      const { crop, dx, dy, size, home } = movedCam;
      const halfX = size.width / 2;
      const halfY = size.height / 2;
      const x = Math.min(LAYOUT_WIDTH - halfX, Math.max(halfX, at.x - dx));
      const y = Math.min(LAYOUT_HEIGHT - halfY, Math.max(halfY, at.y - dy));
      // Back near where the layout puts it, it follows the layout again.
      const spot = Math.hypot(x - home.x, y - home.y) < 24 ? null : { x: Math.round((x / LAYOUT_WIDTH) * 1000) / 1000, y: Math.round((y / LAYOUT_HEIGHT) * 1000) / 1000 };
      const now = props.clip.camSpots?.[crop];
      if (spot ? now?.x !== spot.x || now?.y !== spot.y : now)
        edit((clip) => {
          const { [crop]: _old, ...others } = clip.camSpots ?? {};
          const spots = spot ? { ...others, [crop]: spot } : others;
          if (Object.keys(spots).length) clip.camSpots = spots;
          else delete clip.camSpots;
        });
      return;
    }
    if (movedHook) {
      const middle = at.y - movedHook.dy;
      // Back near where Auto puts it, it places itself again.
      const y = Math.abs(middle - movedHook.auto) < 16 ? null : Math.round(Math.min(0.95, Math.max(0.05, middle / LAYOUT_HEIGHT)) * 1000) / 1000;
      if (hookYOf(props.clip.hook) !== y)
        edit((clip) => {
          clip.hook.y = y;
        });
      return;
    }
    if (movedCaptions) {
      const { dy, snap, one } = movedCaptions;
      const middle = at.y - dy;
      // Back near Auto, all of them follow the layout again; one back near the rest rejoins them.
      const y = snap !== null && Math.abs(middle - snap * LAYOUT_HEIGHT) < 16 ? null : Math.round(Math.min(0.95, Math.max(0.05, middle / LAYOUT_HEIGHT)) * 1000) / 1000;
      if (one) {
        if (one.y !== (y ?? undefined)) edit((clip) => placeCaptionWords(clip, one.from, one.to, (one.y = y ?? undefined)));
      } else if (props.clip.captions.y !== y)
        edit((clip) => {
          clip.captions.y = y;
        });
      return;
    }
    if (!dragged) {
      const ctx = canvas.getContext("2d");
      const corner = ctx && cornerAt(ctx, at);
      const captions = ctx && captionsDrawn(ctx).caption?.box;
      const hook = ctx && hookDrawn(ctx)?.box;
      canvas.style.cursor = corner ? (corner.corner % 2 ? "nesw-resize" : "nwse-resize") : ctx && pictureAt(ctx, at.x, at.y) ? "move" : (hook && nearCaptions(hook, at)) || (captions && nearCaptions(captions, at)) ? "ns-resize" : camAt(at) ? "move" : "";
      return;
    }
    const { id, dx, dy } = dragged;
    const middle = at.x - dx;
    const x = Math.abs(middle - LAYOUT_WIDTH / 2) < 16 ? 0.5 : Math.min(1, Math.max(0, middle / LAYOUT_WIDTH));
    const y = Math.min(1, Math.max(0, (at.y - dy) / LAYOUT_HEIGHT));
    edit((clip) => {
      if (id === KILLFEED_ID) {
        if (clip.killfeed) Object.assign(clip.killfeed, { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
        return;
      }
      if (id === TAG_ID) {
        clip.tag = { ...clipTagOf(clip.tag), x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
        return;
      }
      if (id === CHAT_STACK) {
        const left = Math.min(CHAT_BOX_LEFT_MOST, Math.max(0, (at.x - dx) / LAYOUT_WIDTH));
        const bottom = Math.min(1, Math.max(0.2, (at.y - dy) / LAYOUT_HEIGHT));
        clip.chatLook = { ...clip.chatLook, box: { x: Math.round(left * 1000) / 1000, y: Math.round(bottom * 1000) / 1000 } };
        return;
      }
      if (id.startsWith(CHAT_BOX)) {
        const chat = clip.chats?.find((entry) => CHAT_BOX + entry.id === id);
        if (chat) Object.assign(chat, { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
        return;
      }
      if (id.startsWith(TEXT_BOX)) {
        const text = clip.texts?.find((entry) => TEXT_BOX + entry.id === id);
        if (text) Object.assign(text, { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
        return;
      }
      const image = clip.images?.find((entry) => entry.id === id);
      if (image) image.style = { ...pictureStyleOf(image.style), x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
    });
  };

  const playhead = createMemo(() => toBroadcast(props.clip, time()));
  const cuts = createMemo(() => clipCuts(props.clip));
  const heardWords = createMemo(() => {
    const clip = still();
    const gone = cuts();
    const cut = (word: ClipEdit["words"][number]) => gone.some(([from, to]) => (word.start + word.end) / 2 >= from && (word.start + word.end) / 2 < to);
    return clip.heard ? clip.words.filter((word) => insideClip(clip, word) && !cut(word)) : [];
  });

  const fileTime = (clipTime: number) => playable()?.at(toBroadcast(props.clip, clipTime)) ?? 0;

  /** Asked for while a video still seeks: only the latest waits, as a stream's frames are slow to reach. */
  let nextSeek: number | null = null;
  let nextLowSeek: number | null = null;
  const seek = (clipTime: number) => {
    const next = Math.min(length(), Math.max(0, clipTime));
    setTime(next);
    if (!playable()) return;
    if (player.seeking && !playing()) nextSeek = fileTime(next);
    else {
      nextSeek = null;
      player.currentTime = fileTime(next);
    }
    const small = lowMedia();
    if (!small || !lowReady() || playing()) return;
    const to = small.at(toBroadcast(props.clip, next));
    if (low.seeking) nextLowSeek = to;
    else {
      nextLowSeek = null;
      low.currentTime = to;
    }
  };
  const seeked = () => {
    if (nextSeek !== null) {
      player.currentTime = nextSeek;
      nextSeek = null;
    } else setHandingOver(false);
    paint();
  };
  const lowSeeked = () => {
    if (nextLowSeek !== null) {
      low.currentTime = nextLowSeek;
      nextLowSeek = null;
    }
    paint();
  };
  /** The full picture, or while it's still finding a scrubbed-to frame, the small copy that's quicker there. */
  const shown = () => {
    if (!ready()) return null;
    if (!playing() && lowReady() && (player.seeking || nextSeek !== null)) return low;
    return player;
  };

  const tick = () => {
    const loaded = playable();
    if (!playing() || !loaded) return;
    const at = props.clip.start + player.currentTime - loaded.at(props.clip.start);
    // A frame early, so a cut's first frame never shows.
    const cut = cutAt(props.clip, at + 0.02);
    if (at >= props.clip.end || (cut && cut[1] >= props.clip.end)) {
      player.pause();
      seek(0);
      return;
    }
    if (cut) player.currentTime = loaded.at(cut[1]);
    setTime(toClipTime(props.clip, cut ? cut[1] : at));
    if ("requestVideoFrameCallback" in player) player.requestVideoFrameCallback(tick);
    else requestAnimationFrame(tick);
  };

  // The cleaned sound plays at its own pitch only, so away from 1× the video's own sound plays instead.
  const cleaned = () => speed() === 1;
  const cleanPlaying = useCleanPreview({ clip: () => props.clip, media, player: () => player, time, playing: () => playing() && cleaned(), volume: () => (silent() ? 0 : volume() * soundOf(props.clip)) });
  createEffect(() => (player.volume = cleanPlaying() && cleaned() ? 0 : volume() * soundOf(props.clip)));
  createEffect(() => {
    // A newly loaded video starts at its default rate.
    player.defaultPlaybackRate = speed();
    player.playbackRate = speed();
  });
  useMusicPreview({ clip: () => props.clip, time, playing, length, speed, volume: () => (silent() ? 0 : volume()) });

  // The hook's sounds play as the playhead passes them; starting from the top counts as passing 0.
  let heard = 0;
  createEffect(
    on(time, (now) => {
      const { hook } = props.clip;
      if (playing() && !silent() && hook.on && hook.sounds && hook.text.trim() && hookMotionOf(hook) === "drop") playHookSounds(hook.seconds, heard, now, hookVolumeOf(hook) * volume());
      if (playing() && !silent()) playEffects(props.clip, heard, now, volume());
      heard = now;
    }),
  );
  createEffect(on(playing, (now) => !now && stopEffects()));

  let playedFrom: number | null = null;
  /** Adds the seconds played since it last started to the clip's `watched`. */
  const noteWatched = () => {
    if (playedFrom === null) return;
    const seconds = (performance.now() - playedFrom) / 1000;
    playedFrom = null;
    if (seconds >= 0.5) props.update((clip) => void (clip.watched = Math.round(((clip.watched ?? 0) + seconds) * 10) / 10));
  };
  createEffect(on(playing, (now) => (now ? (playedFrom ??= performance.now()) : noteWatched()), { defer: true }));
  onCleanup(stopEffects);

  const play = () => {
    if (!playable() || framing()) return;
    if (time() >= length() - 0.05) seek(0);
    heard = time() - 0.01;
    nextSeek = null;
    player.currentTime = fileTime(time());
    void player.play().catch(() => setPlaying(false));
  };
  const toggle = () => (playing() ? player.pause() : play());

  // A new clip, or one trimmed so the playhead falls outside it, starts again from the top.
  createEffect(
    on(
      () => props.clip.id,
      () => {
        player?.pause();
        setTime(0);
        setSelection(null);
      },
      { defer: true },
    ),
  );
  createEffect(() => {
    if (time() > length()) seek(length());
  });

  createEffect(
    on(
      () => props.clip.id,
      () => {
        if (!props.clip.looked) warmFacecamFinder();
      },
    ),
  );
  const canPlay = createMemo(() => !!playable());
  createEffect(
    on(canPlay, (can) => {
      if (!can || props.clip.looked) return;
      void lookFirst(playable()!);
    }),
  );

  async function lookFirst(loaded: ClipPlay & { file?: File }) {
    setFinding(true);
    props.update(await firstLook(props.video, props.clip, loaded));
    setFinding(false);
  }

  async function findFacecam() {
    const loaded: (ClipPlay & { file?: File }) | undefined = playable();
    if (!loaded) return;
    setFinding(true);
    try {
      const found = await findStreamLook(loaded.file ?? loaded.url, loaded.at(props.clip.start), loaded.at(props.clip.end), { category: props.video.game });
      const wanted = preferredLayout(props.clip, templateForNewClips());
      const look = styledLook(found, wanted.layout, wanted.crops);
      // Say what happened, and keep the layout someone chose when no one is there.
      if (!found.crops.facecam && !found.crops.gameplay) {
        toast(t("No facecam found"), { description: t("Drag the Facecam box onto it instead.") });
        return;
      }
      toast(t("Facecam found"));
      edit((clip) => {
        clip.layout = look.layout;
        clip.crops = look.crops;
        if (look.picture) clip.picture = look.picture;
        else delete clip.picture;
        clip.looked = true;
      });
    } catch (error) {
      console.warn("[clips] facecam not found", error);
      toast.error(t("The facecam couldn't be looked for"), { description: (error as Error).message });
      props.update((clip) => {
        clip.looked = true;
      });
    } finally {
      setFinding(false);
    }
  }

  const trim = (start: number, end: number) => {
    const next = trimmed(props.clip, start, end);
    setSelection(null);
    edit((clip) => {
      clip.start = next.start;
      clip.end = next.end;
    });
  };

  const startAtPlayhead = () => {
    trim(toBroadcast(props.clip, time()), props.clip.end);
    seek(0);
  };
  const endAtPlayhead = () => trim(props.clip.start, toBroadcast(props.clip, time()));

  const seekTo = (at: number) => seek(toClipTime(props.clip, at));

  const setCuts = (cuts: Cut[]) => {
    const at = toBroadcast(props.clip, time());
    edit((clip) => {
      clip.cuts = cuts;
    });
    setSelection(null);
    seekTo(at);
  };

  const cutOut = (ranges: TimeRange[]) => {
    const next = withCuts(props.clip, ranges);
    if (!next) {
      toast(t("That would cut the whole clip"));
      return;
    }
    setCuts(next);
  };

  /** With nothing picked yet, picks two seconds from the playhead to show how. */
  const cutPicked = () => {
    const picked = selection();
    if (picked) return cutOut([picked]);
    const from = Math.min(toBroadcast(props.clip, time()), props.clip.end - 2);
    setSelection([Math.max(props.clip.start, from), Math.min(props.clip.end, from + 2)]);
  };

  const restore = (cuts: Cut[]) =>
    setCuts((props.clip.cuts ?? []).filter(([from, to]) => !cuts.some(([a, b]) => from < b && to > a)));

  const moveCut = (cut: Cut, next: Cut) => {
    const cuts = resizedCuts(props.clip, cut, next);
    if (!cuts) return false;
    edit((clip) => {
      clip.cuts = cuts;
    });
    return true;
  };

  const split = () => setSplits(liveSplits(props.clip, [...splits(), toBroadcast(props.clip, time())]));
  const addTextHere = () => {
    player.pause();
    addTextAt(props.clip, edit, toBroadcast(props.clip, time()));
  };

  /** A click moves the playhead, and picks the part it lands in when a split bounds it. */
  const clickAt = (at: number) => {
    seekTo(at);
    const piece = pieceAt(props.clip, splits(), at);
    const marks = shownSplits();
    setSelection(piece && marks.some((mark) => mark === piece[0] || mark === piece[1]) ? piece : null);
  };

  /** Sets the picked part's in (0) or out (1) at the playhead; the other end is kept, or the clip's. */
  const mark = (edge: 0 | 1) => {
    const at = toBroadcast(props.clip, time());
    const picked = selection();
    const next: Cut =
      edge === 0 ? [at, picked && picked[1] > at ? picked[1] : props.clip.end] : [picked && picked[0] < at ? picked[0] : props.clip.start, at];
    setSelection(next[1] - next[0] >= 0.1 ? next : null);
  };

  /** Moves the playhead to the next edit, or the one before. */
  const jump = (way: 1 | -1) => {
    const points = editPoints(props.clip, splits());
    const next = way > 0 ? points.find((point) => point > time() + 0.01) : points.findLast((point) => point < time() - 0.01);
    if (next !== undefined) seek(next);
  };

  // Undo: edits a moment apart are one step, so a drag undoes in one go.
  const [past, setPast] = createSignal<ClipTimeline[]>([]);
  const [future, setFuture] = createSignal<ClipTimeline[]>([]);
  const timeline = () => clipTimeline(props.clip);
  let resting = timeline();
  let restingKey = JSON.stringify(resting);
  let restingId = props.clip.id;
  let moving = false;
  /** Undo's own change, which the watch below runs through as it's made. */
  let travelling = false;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(quiet);
    moving = false;
    resting = timeline();
    restingKey = JSON.stringify(resting);
  };
  onCleanup(() => clearTimeout(quiet));
  createEffect(
    on(
      () => [props.clip.id, JSON.stringify(timeline())] as const,
      ([id, now]) => {
        if (id !== restingId) {
          restingId = id;
          setPast([]);
          setFuture([]);
          settle();
          return;
        }
        if (travelling || now === restingKey) return;
        if (!moving) {
          setPast((list) => [...list.slice(-99), resting]);
          setFuture([]);
          moving = true;
        }
        clearTimeout(quiet);
        quiet = setTimeout(settle, 400);
      },
      { defer: true },
    ),
  );

  const travel = (from: () => ClipTimeline[], setFrom: (list: ClipTimeline[]) => void, setTo: (change: (list: ClipTimeline[]) => ClipTimeline[]) => void) => {
    const list = from();
    const to = list[list.length - 1];
    if (!to) return;
    settle();
    const at = toBroadcast(props.clip, time());
    setTo((other) => [...other, resting]);
    setFrom(list.slice(0, -1));
    travelling = true;
    try {
      edit((clip) => restoreTimeline(clip, to));
    } finally {
      travelling = false;
    }
    setSelection(null);
    settle();
    seekTo(Math.min(to.end, Math.max(to.start, at)));
  };
  const undo = () => travel(past, setPast, setFuture);
  const redo = () => travel(future, setFuture, setPast);

  /** Words heard of the clip's whole range, so trims and cuts have them later; the captions are made from them too. */
  /** What one of the upload's audio tracks says over the clip, broadcast time, or its main one's with none. Null once the video's gone. */
  async function listenTo(track: number | undefined): Promise<TrackHeard | null> {
    const loaded = media() ?? (await clipMedia(props.video, props.clip, shut.signal).catch(() => null));
    if (!loaded) return null;
    const { range } = props.clip;
    const speech = await extractSpeechWav(loaded.file, loaded.at(range.start), loaded.at(range.end), track);
    if (!speech) return { words: [], quiet: [] };
    const { language, game, title } = props.clip.video ?? props.video;
    const heard = snapToSpeech(await transcribeAudio(speech.wav, { language, about: [game, title, loaded.file.name] }), speech.envelope);
    const shift = range.start - loaded.at(range.start) + speech.mediaStart;
    const words = heard.flatMap((segment) => segment.words).map((word) => ({ ...word, start: Math.round((word.start + shift) * 1000) / 1000, end: Math.round((word.end + shift) * 1000) / 1000 }));
    return { words, quiet: [...quietVoices(voiceLevels(heard, speech.envelope))] };
  }

  async function listen(): Promise<boolean> {
    const tracks = captionTracksOf(props.clip);
    const heard = await Promise.all((tracks ?? [undefined]).map(listenTo));
    if (heard.some((entry) => !entry)) return false;
    props.update((clip) => {
      clip.words = [];
      heard.forEach((entry, index) => putTrackHeard(clip, entry!, tracks?.[index]));
      clip.heard = true;
    });
    return props.clip.words.length > 0;
  }

  /** One listen at a time, however often captions are asked for. */
  let listening: Promise<boolean> | null = null;
  const [captioning, setCaptioning] = createSignal(false);
  const listenOnce = (work: () => Promise<boolean>) => {
    if (!listening) {
      setCaptioning(true);
      listening = work().finally(() => {
        listening = null;
        setCaptioning(false);
      });
    }
    return listening;
  };
  const hear = () => listenOnce(listen);

  const [fetchedTracks] = createResource(
    () => media()?.file,
    (file) => audioTrackNames(file),
  );
  const audioTracks = () => settled(fetchedTracks) ?? [];

  /**
   * The tracks the captions were heard on, or will be; null while it's the person's to pick, which they're asked
   * as captions are made. Words heard before tracks could be picked came from the main one.
   */
  const captionTracks = () =>
    captionTracksOf(props.clip) ?? (props.clip.heard ? [1] : captionTracksFor(audioTracks().length, rememberedCaptionTracks()));

  /** A track turned off keeps its words for when it's back on; one never heard is heard now, alone. */
  async function toggleTrack(track: number) {
    const on = captionTracks() ?? [];
    if (captioning()) return;
    const next = toggledTracks(on, track).sort((a, b) => a - b);
    if (next.join() === on.join()) return;
    try {
      let done = !props.clip.heard || on.includes(track);
      edit((clip) => {
        if (!clip.heard) {
          clip.captions.tracks = next;
          delete clip.captions.track;
        } else if (on.includes(track)) setTrackAside(clip, track);
        else done = bringTrackBack(clip, track);
      });
      if (!done) {
        done = await listenOnce(async () => {
          const heard = await listenTo(track);
          if (!heard) return false;
          props.update((clip) => {
            if (!captionTracksOf(clip)) clip.captions.tracks = [...on];
            putTrackHeard(clip, heard, track);
          });
          return true;
        });
      }
      if (done) rememberCaptionTracks(next);
    } catch (error) {
      if (error instanceof CaptionsRanOut) return;
      console.warn("[clips] captions not made", error);
      toast.error(t("Could not add captions"), error instanceof Error ? { description: error.message } : {});
    }
  }

  async function caption() {
    try {
      // Picked before anything is heard, so the hours aren't spent on the wrong track first.
      const loaded = media() ?? (await clipMedia(props.video, props.clip, shut.signal).catch(() => null));
      if (loaded && !captionTracksOf(props.clip)) {
        const names = await audioTrackNames(loaded.file);
        if (names.length > 1) {
          const tracks = await chooseCaptionTracks(names);
          if (tracks === null) return;
          props.update((clip) => {
            clip.captions.tracks = tracks;
            delete clip.captions.track;
          });
        }
      }
      await hear();
    } catch (error) {
      if (error instanceof CaptionsRanOut) return;
      console.warn("[clips] captions not made", error);
      toast.error(t("Could not add captions"), error instanceof Error ? { description: error.message } : {});
    }
  }

  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || isInputTarget(event)) return;
    const key = event.key.toLowerCase();
    if ((MAC ? event.metaKey : event.ctrlKey) && !event.altKey && (key === "z" || key === "y")) {
      if (key === "y" || event.shiftKey) redo();
      else undo();
      event.preventDefault();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if ((event.key === "Delete" || event.key === "Backspace") && chosenBox()) removeChosenBox();
    else if ((event.key === "Delete" || event.key === "Backspace") && selection()) cutPicked();
    else if (event.key === "Escape" && chosenBox()) setChosenBox(null);
    else if (event.key === "Escape" && selection()) setSelection(null);
    else if (empty && "xsio[]".includes(key)) return;
    else if (key === "x") cutPicked();
    else if (key === "s") split();
    else if (key === "t") addTextHere();
    else if (key === "i") mark(0);
    else if (key === "o") mark(1);
    else if (event.key === " ") toggle();
    else if (event.key === "ArrowLeft") seek(time() - (event.shiftKey ? 1 : FRAME));
    else if (event.key === "ArrowRight") seek(time() + (event.shiftKey ? 1 : FRAME));
    else if (event.key === "ArrowUp") jump(-1);
    else if (event.key === "ArrowDown") jump(1);
    else if (event.key === "Home") seek(0);
    else if (event.key === "End") seek(length());
    else if (event.key === "=" || event.key === "+") bar()?.zoomBy(ZOOM_STEP);
    else if (event.key === "-") bar()?.zoomBy(1 / ZOOM_STEP);
    else if (event.key === "\\") bar()?.fit();
    else if (event.key === "[") startAtPlayhead();
    else if (event.key === "]") endAtPlayhead();
    else return;
    event.preventDefault();
  };
  onMount(() => {
    document.addEventListener("keydown", onKey);
    onCleanup(() => document.removeEventListener("keydown", onKey));
  });

  const remember = (made: NonNullable<ClipEdit["project"]>) =>
    props.update((clip) => {
      clip.project = made;
    });

  async function run(kind: Busy["kind"], action: (signal: AbortSignal) => Promise<void>) {
    if (busy()) return;
    player.pause();
    work = new AbortController();
    setBusy({ kind, progress: null });
    try {
      await action(work.signal);
    } catch (error) {
      const stage = busy()?.progress == null ? "making" : "rendering";
      if (work.signal.aborted) {
        track("clip_cancelled", { action: kind, stage });
      } else {
        const message = error instanceof Error ? error.message : String(error);
        track("clip_failed", { action: kind, stage, error: `${(error as Error)?.name ?? "Error"}: ${message}`.slice(0, 200), ...clipLook(props.clip) });
        toast.error(t("That clip couldn't be made"), { description: message });
      }
    } finally {
      setBusy(null);
      work = null;
    }
  }

  // One clip_closed per clip opened, whether it's closed, swapped or the tab goes away; `outcome` is what was last made.
  const openedAt = performance.now();
  let outcome: "none" | "downloaded" | "scheduled" = "none";
  let closed = false;
  const finished = (made: typeof outcome, event: string, extra?: Record<string, boolean>) => {
    outcome = made;
    track(event, { ...clipLook(props.clip), ...extra });
  };
  const close = () => {
    if (closed) return;
    closed = true;
    noteWatched();
    const clip = props.clip as ClipEdit | undefined;
    track("clip_closed", { outcome, seconds_open: Math.round((performance.now() - openedAt) / 1000), seconds_watched: Math.round(clip?.watched ?? 0), ...(clip ? clipLook(clip) : {}) });
  };
  onMount(() => {
    track("clip_opened", { source: clipLook(props.clip).source, score: props.clip.score ?? undefined });
    window.addEventListener("pagehide", close);
    onCleanup(() => {
      window.removeEventListener("pagehide", close);
      close();
    });
  });

  const schedule = () =>
    run("schedule", async (signal) => {
      const made = await clipProject(props.video, props.clip, remember, signal, markSide);
      handOffWords({ key: made.key, caption: props.clip.caption, title: props.clip.title });
      handPostVideo({ key: made.key, settings: clipExportSettings(made.fps) });
      props.update((clip) => {
        clip.scheduled = true;
      });
      finished("scheduled", "clip_scheduled");
      navigate(`${appRoute("new-post")}&project=${encodeURIComponent(made.key)}`);
    });

  const download = () =>
    run("download", async (signal) => {
      const made = await clipProject(props.video, props.clip, remember, signal, markSide);
      await downloadClip(made, props.clip.title, (progress) => setBusy({ kind: "download", progress }), signal);
      props.update((clip) => {
        clip.downloaded = true;
      });
      finished("downloaded", "clip_downloaded", { watermark: clipsWatermarked() });
    });

  const original = () =>
    run("download", async (signal) => {
      await downloadOriginal(props.video, props.clip, props.clip.title, signal);
      props.update((clip) => {
        clip.downloaded = true;
      });
      finished("downloaded", "clip_downloaded", { original: true });
    });

  const busyText = () => {
    const now = busy();
    if (!now) return "";
    if (now.kind === "download" && now.progress !== null) return t("Rendering {percent}%", { percent: now.progress });
    return t("Making the clip…");
  };

  const actions: ClipActions = { clip: props.clip.id, busy, busyText, cancel: () => work?.abort(), schedule, download, downloadOriginal: original };
  props.onActions(actions);
  onCleanup(() => props.onActions(null, actions));

  const setCrop = (id: CropId, box: Box) =>
    edit((clip) => {
      clip.crops = { ...clip.crops, [id]: box };
    });
  const cropping = () => stage() === "crop";
  const preview = () => (cropping() ? null : (NETWORK_PREVIEWS.find((entry) => entry.id === networkPreview()) ?? null));
  // The clip and the app drawn around it, in hundredths of the width of the box holding both.
  const framed = createMemo(() => {
    const shown = preview();
    const bounds = shown ? previewBounds(CLIP, shown, inPhone(shown, CLIP)) : CLIP;
    const scale = 100 / bounds.width;
    return {
      aspect: bounds.width / bounds.height,
      video: { x: (CLIP.x - bounds.x) * scale, y: (CLIP.y - bounds.y) * scale, width: CLIP.width * scale, height: CLIP.height * scale },
    };
  });
  const cqw = (value: number) => `${value}cqw`;

  return (
    // Stacked on phones and tablets: the preview stays pinned while the timeline and tabs scroll under it, and shrinks while typing so the keyboard leaves room.
    <div class="flex min-h-0 min-w-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto max-lg:scroll-pt-[calc(var(--clip-stage)+80px)] max-lg:[--clip-stage:clamp(240px,44svh,520px)] max-lg:has-[aside_:is(textarea,input[type=text],input:not([type])):focus]:[--clip-stage:clamp(120px,22svh,200px)]">
      <section class="flex min-h-0 min-w-0 flex-1 flex-col max-lg:contents">
        <div class="relative flex h-11 shrink-0 items-center gap-2 border-b border-(--plane-border-subtle) px-3">
          <button
            type="button"
            aria-label={t("All clips")}
            class="grid size-7 place-items-center rounded-md text-muted-foreground outline-none press hover:bg-accent hover:text-foreground focus-ring max-md:hidden lg:hidden"
            onClick={props.onBack}
          >
            <PlaneIcon name="chevron-left" class="size-4" />
          </button>
          <span class="min-w-0 flex-1 truncate text-sm font-medium text-foreground max-md:hidden lg:hidden">{props.clip.title || t("Untitled clip")}</span>
          <span class="flex shrink-0 items-center gap-1 max-md:mr-auto lg:hidden">
            <Show
              when={props.clip.reason || props.clip.parts || props.clip.marks || props.clip.said || props.clip.typed}
              fallback={
                <Show when={props.clip.score !== null}>
                  <span class="px-2 text-xs font-medium text-muted-foreground tabular-nums">{t("Virality {score}", { score: props.clip.score })}</span>
                </Show>
              }
            >
              <Popover placement="bottom-start">
                <PopoverTrigger class="flex h-7 shrink-0 items-center rounded-md px-2 text-xs font-medium text-muted-foreground tabular-nums outline-none press hover:bg-accent hover:text-foreground focus-ring data-[expanded]:bg-accent data-[expanded]:text-foreground">
                  {props.clip.score === null ? t("Virality") : t("Virality {score}", { score: props.clip.score })}
                </PopoverTrigger>
                <PopoverPortal>
                  <PopoverContent class="z-[10000] w-80 rounded-xl p-4">
                    <Virality clip={props.clip} />
                  </PopoverContent>
                </PopoverPortal>
              </Popover>
            </Show>
          </span>
          <Segmented
            class="w-48 lg:mx-auto"
            options={STAGES.map((entry) => ({ id: entry.id, label: t(entry.label) }))}
            value={stage()}
            onChange={setStage}
            label={t("Show")}
          />
          <Show when={!cropping()}>
            <span class="flex items-center gap-1 lg:absolute lg:right-3">
              <RemoveWatermark class="max-sm:hidden" />
              <NetworkPreviewPicker
                value={networkPreview()}
                onChange={(shown) => setNetworkPreview(shown?.id ?? null)}
                placement="bottom-end"
                class="h-7"
              />
            </span>
          </Show>
          <Show when={cropping()}>
            <span class="flex items-center gap-1 lg:absolute lg:right-3">
              <Show when={Object.keys(props.clip.crops).length > 0}>
                <Button
                  variant="ghost"
                  class="h-7 px-2 text-xs"
                  onClick={() =>
                    edit((clip) => {
                      clip.crops = {};
                    })
                  }
                >
                  {t("Reset")}
                </Button>
              </Show>
              <Button variant="ghost" class="h-7 gap-1.5 px-2 text-xs" disabled={finding() || empty} onClick={() => void findFacecam()}>
                <Icon name={finding() ? "spinner-loader" : "scan-face"} class={finding() ? "size-3.5 animate-spin" : "size-3.5"} />
                {finding() ? t("Looking…") : t("Find facecam")}
              </Button>
            </span>
          </Show>
        </div>

        <div class="relative min-h-0 flex-1 overflow-hidden bg-(--plane-surface-2) p-4 max-lg:sticky max-lg:top-0 max-lg:z-20 max-lg:h-(--clip-stage) max-lg:flex-none max-lg:p-3">
          <div class="flex size-full items-center justify-center gap-4 [container-type:size]">
          <Show when={cropping()}>
            <div class="shrink-0" style={{ width: CROP_WIDTH }}>
              <CropEditor layout={layoutAt(props.clip, playhead())} crops={props.clip.crops} picture={props.clip.picture} source={ready() ? player : null} onChange={setCrop} />
            </div>
          </Show>
          <div
            class="relative shrink-0 [container-type:inline-size]"
            style={
              cropping()
                ? { width: `calc(${CROP_WIDTH} * 81 / 256)`, height: `calc(${CROP_WIDTH} * 9 / 16)` }
                : { width: `min(100cqw, calc(100cqh * ${framed().aspect}))`, height: `min(100cqh, calc(100cqw / ${framed().aspect}))` }
            }
          >
          <div
            class={cx("absolute overflow-hidden bg-black", !inPhone(preview(), CLIP) && "rounded-lg shadow-sm")}
            style={{ left: cqw(framed().video.x), top: cqw(framed().video.y), width: cqw(framed().video.width), height: cqw(framed().video.height) }}
          >
            <video
              ref={player}
              src={source()}
              class="pointer-events-none absolute inset-0 size-full object-contain"
              muted={silent()}
              playsinline
              preload="auto"
              onLoadedData={() => {
                setLoadedUrl(player.currentSrc);
                seek(time());
              }}
              onEmptied={() => setLoadedUrl(null)}
              onError={() => setHandingOver(false)}
              onSeeked={seeked}
              onPlay={() => {
                setPlaying(true);
                tick();
              }}
              onPause={() => setPlaying(false)}
            />
            <video
              ref={low}
              src={lowMedia()?.url}
              class="pointer-events-none absolute inset-0 size-full object-contain opacity-0"
              muted
              playsinline
              preload="auto"
              aria-hidden="true"
              onLoadedData={() => {
                setLowReady(true);
                seek(time());
              }}
              onEmptied={() => setLowReady(false)}
              onSeeked={lowSeeked}
            />
            <canvas
              ref={canvas}
              class="relative size-full touch-none"
              role="img"
              aria-label={t("Preview of the clip")}
              onPointerDown={grabPicture}
              onPointerMove={movePicture}
              onPointerUp={() => (dragged = resized = movedCaptions = movedHook = movedCam = null)}
              onPointerCancel={() => (dragged = resized = movedCaptions = movedHook = movedCam = null)}
              onClick={() => {
                if (grabbed) grabbed = false;
                else toggle();
              }}
            />
            <Show when={empty}>
              <div class="absolute inset-0 grid place-items-center">{props.empty}</div>
            </Show>
            <Show when={!empty && (!playable() || (fetched.loading && !settled(fetchedPlay)) || framing())}>
              <span class={cx("absolute inset-0 grid place-items-center overflow-hidden bg-black", !framing() && "pointer-events-none")}>
                {/* The clip's first frame, from the stream's seek-bar pictures, until its own picture and layout are in. */}
                <StoryboardThumb
                  board={props.video.storyboard}
                  seconds={props.clip.start}
                  still={props.clip.thumb}
                  class="absolute top-0 left-1/2 h-full w-auto -translate-x-1/2 scale-110 rounded-none bg-transparent blur-lg brightness-40"
                />
                <Show when={!failed()}>
                  <StoryboardThumb
                    board={props.video.storyboard}
                    seconds={props.clip.start}
                    still={props.clip.thumb}
                    class="absolute inset-x-0 top-1/2 w-full -translate-y-1/2 rounded-none bg-transparent brightness-60"
                  />
                </Show>
                <Show
                  when={!failed()}
                  fallback={
                    <span class="pointer-events-auto relative flex flex-col items-center gap-3 px-6 text-center text-xs text-white/70">
                      {(fetched.error as Error)?.message || t("The video couldn't be loaded.")}
                      <Button variant="secondary" size="small" onClick={() => void fetchAgain()}>
                        {t("Try again")}
                      </Button>
                    </span>
                  }
                >
                  <Icon name="spinner-loader" class="relative size-6 animate-spin text-white/70" />
                </Show>
              </span>
            </Show>
            {/* Clips that open without words (a viewer's clip, one added by hand) are captioned only when asked: it spends caption hours. The Captions tab has its own button. */}
            <Show when={playable() && !framing() && props.clip.captions.on && !props.clip.heard && inspectorTab() !== "captions"}>
              <span class="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
                <button
                  type="button"
                  class="pointer-events-auto flex h-7 items-center gap-1.5 rounded-full bg-black/55 px-3 text-xs text-white outline-none backdrop-blur-md transition-colors hover:bg-black/70 focus-ring disabled:hover:bg-black/55"
                  disabled={captioning()}
                  onClick={() => void caption()}
                >
                  <Icon name={captioning() ? "spinner-loader" : "plus-add-small"} class={cx("size-3.5", captioning() && "animate-spin")} />
                  {captioning() ? t("Generating…") : t("Generate captions")}
                </button>
              </span>
            </Show>
            <Show when={playable() && !framing() && !playing() && ready()}>
              <span class="pointer-events-none absolute inset-0 grid place-items-center">
                <span class="grid size-12 place-items-center rounded-full bg-black/35 text-white shadow-lg shadow-black/25 ring-1 ring-white/25 backdrop-blur-md">
                  <svg viewBox="0 0 24 24" class="size-5" fill="currentColor" aria-hidden="true">
                    <path d="M7.9 5.6v12.8a1.1 1.1 0 0 0 1.66.95l10.3-6.4a1.1 1.1 0 0 0 0-1.9l-10.3-6.4A1.1 1.1 0 0 0 7.9 5.6Z" />
                  </svg>
                </span>
              </span>
            </Show>
          </div>
          <Show when={preview()}>
            {(shown) => (
              <div class="pointer-events-none absolute inset-0 select-none" aria-hidden="true">
                <PreviewScreen preview={shown()} video={framed().video} length={cqw} class="rounded-lg" around="var(--plane-surface-2)" />
              </div>
            )}
          </Show>
          </div>
          </div>
        </div>

        <div class="@container isolate flex shrink-0 flex-col gap-3.5 border-t border-(--plane-border-subtle) px-4 pt-3 pb-4">
          <div class="flex flex-wrap items-center gap-2 @4xl:grid @4xl:grid-cols-[1fr_auto_1fr] pointer-coarse:[&_button]:min-h-9 pointer-coarse:[&_button]:min-w-9">
            <div class="flex items-center gap-0.5">
              <Button variant="ghost" size="icon-square" aria-label={t("Undo")} title={`${t("Undo")} (${MAC ? "⌘Z" : "Ctrl+Z"})`} disabled={!past().length} onClick={undo}>
                <Undo2 class={GLYPH} aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon-square" aria-label={t("Redo")} title={`${t("Redo")} (${MAC ? "⇧⌘Z" : "Ctrl+Y"})`} disabled={!future().length} onClick={redo}>
                <Redo2 class={GLYPH} aria-hidden="true" />
              </Button>
              <span class="mx-1.5 h-4 w-px bg-(--plane-border-subtle)" aria-hidden="true" />
              <Button variant="ghost" class={TOOL} title={t("Split at the playhead (S). Each part can then have its own layout.")} aria-label={t("Split")} disabled={!ready()} onClick={split}>
                <SplitIcon class={GLYPH} aria-hidden="true" />
                <span class="max-md:sr-only">{t("Split")}</span>
              </Button>
              <Button variant="ghost" class={TOOL} title={t("Cut (X)")} aria-label={t(CUT)} disabled={!ready()} onClick={cutPicked}>
                <Scissors class={GLYPH} aria-hidden="true" />
                <span class="max-md:sr-only">{t(CUT)}</span>
              </Button>
              <Button variant="ghost" class={TOOL} title={t("Add text at the playhead (T)")} aria-label={t("Add text")} disabled={!ready() && !empty} onClick={addTextHere}>
                <LetterT class={GLYPH} aria-hidden="true" />
                <span class="max-md:sr-only">{t("Text")}</span>
              </Button>
            </div>
            <div class="flex items-center gap-3 @max-4xl:ml-auto">
              <button
                type="button"
                class="grid size-8 place-items-center rounded-full bg-foreground text-background outline-none hover:bg-foreground/85 focus-ring disabled:pointer-events-none disabled:opacity-50"
                aria-label={playing() ? t("Pause") : t("Play")}
                disabled={!ready() || framing()}
                onClick={toggle}
              >
                <Icon name={playing() ? "pause" : "play"} class={cx("size-5", !playing() && "translate-x-px")} />
              </button>
              <span class="text-[13px] whitespace-nowrap tabular-nums text-muted-foreground">
                <span class="text-foreground">{clock(time(), true)}</span>
                <span class="px-1 opacity-60">/</span>
                {clock(length(), true)}
              </span>
            </div>
            <div class="flex items-center justify-end">
              <div class="flex items-center gap-0.5">
                <DropdownMenu placement="top-end">
                  <DropdownMenuTrigger
                    as={Button}
                    variant="ghost"
                    size={speed() === 1 ? "icon-square" : "default"}
                    class={cx(speed() !== 1 && "button-type gap-1 pr-2 pl-1.5 tabular-nums")}
                    title={t("Speed")}
                    aria-label={`${t("Speed")}: ${speed()}×`}
                  >
                    <Gauge class={GLYPH} aria-hidden="true" />
                    <Show when={speed() !== 1}>{speed()}×</Show>
                  </DropdownMenuTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuContent class="min-w-24">
                      {SPEEDS.map((rate) => (
                        <DropdownMenuItem tone="neutral" class="tabular-nums" onSelect={() => setSpeed(rate)}>
                          {rate}×
                          <Show when={speed() === rate}>
                            <Check class="ml-auto size-3.5" aria-hidden="true" />
                          </Show>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenuPortal>
                </DropdownMenu>
                <Button variant="ghost" size="icon-square" aria-label={t("Zoom out")} title={`${t("Zoom out")} (-)`} disabled={(bar()?.zoom() ?? 1) <= 1} onClick={() => bar()?.zoomBy(1 / ZOOM_STEP)}>
                  <ZoomOut class={GLYPH} aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-square"
                  aria-label={t("Zoom in")}
                  title={`${t("Zoom in")} (+)`}
                  disabled={(bar()?.zoom() ?? 1) >= (bar()?.maxZoom() ?? 1)}
                  onClick={() => bar()?.zoomBy(ZOOM_STEP)}
                >
                  <ZoomIn class={GLYPH} aria-hidden="true" />
                </Button>
                <span class="group/sound flex items-center">
                  <Button
                    variant="ghost"
                    size="icon-square"
                    aria-label={silent() ? t("Turn sound on") : t("Turn sound off")}
                    aria-pressed={!silent()}
                    onClick={() => {
                      if (volume() === 0) setVolume(1);
                      setMuted(!silent());
                    }}
                  >
                    <Show when={!silent()} fallback={<VolumeX class={GLYPH} aria-hidden="true" />}>
                      <Show when={volume() < 0.5} fallback={<Volume2 class={GLYPH} aria-hidden="true" />}>
                        <Volume1 class={GLYPH} aria-hidden="true" />
                      </Show>
                    </Show>
                  </Button>
                  <div class="w-0 overflow-hidden transition-[width] duration-150 group-hover/sound:w-20 group-focus-within/sound:w-20">
                    <div class="w-20 pr-1.5 pl-1">
                      <SliderRow
                        label={t("Volume")}
                        hideLabel
                        value={muted() ? 0 : volume()}
                        min={0}
                        max={1}
                        step={0.01}
                        onChange={(value) => {
                          setVolume(value);
                          setMuted(false);
                        }}
                      />
                    </div>
                  </div>
                </span>
              </div>
            </div>
          </div>
          <TrimBar
            range={props.clip.range}
            start={props.clip.start}
            end={props.clip.end}
            at={playhead()}
            frames={failed() || empty ? [] : strip()}
            framesAt={(times) => clipFramesAt(props.video, props.clip, times)}
            peaks={settled(fetchedPeaks)}
            words={heardWords()}
            cuts={cuts()}
            splits={shownSplits()}
            selection={selection()}
            onTrim={trim}
            onSeek={seekTo}
            onClickAt={clickAt}
            onSelect={setSelection}
            onCut={cutPicked}
            onRestore={restore}
            onMoveCut={moveCut}
            api={(api) => setBar(() => api)}
            above={(view) => <LayoutStrip view={view} clip={props.clip} splits={shownSplits()} at={playhead()} update={edit} onSeek={seekTo} />}
            lanes={(view) => <ClipLanes view={view} video={props.video} clip={props.clip} update={edit} onSeek={seekTo} />}
            marks={(view) => <ClipMarks view={view} video={props.video} clip={props.clip} />}
            ruler={(view) => <KillPins view={view} clip={props.clip} />}
          />
        </div>
      </section>

      <aside class="flex w-[clamp(380px,calc(14vw+116px),456px)] shrink-0 flex-col border-l border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:w-full max-lg:border-t max-lg:border-l-0">
        <ClipInspector
          video={props.video}
          clip={props.clip}
          update={edit}
          everyClip={props.everyClip}
          source={ready() ? player : null}
          at={playhead()}
          onSeek={seekTo}
          captioning={captioning()}
          onCaption={() => void caption()}
          audioTracks={audioTracks()}
          audioTracksOn={captionTracks() ?? []}
          onAudioTrack={(track) => void toggleTrack(track)}
          finding={finding()}
          onFindFacecam={() => void findFacecam()}
          onCrops={() => setStage("crop")}
          playing={playing()}
          onPlay={(on) => (on ? play() : player.pause())}
        />
      </aside>
    </div>
  );
}

