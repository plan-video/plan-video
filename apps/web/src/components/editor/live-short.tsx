/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Auto-edit edits the open video where it's watched: a cursor goes through it, cuts it and puts things on it, as a
// person would. All of it is one step to undo.

import { useLocation, useNavigate } from "@solidjs/router";
import { useWorld } from "@plan.video/koota-solid";
import { Computed, FrameRate, RenderSurface, getActiveEntity, isScene, setPlayhead, stopPlayback, store, togglePlayback, worldToScreen } from "@plan.video/runtime";
import { For, Show, createEffect, createMemo, createSignal, lazy, on, onCleanup, onMount, Suspense } from "solid-js";
import { createStore } from "solid-js/store";
import { Portal } from "solid-js/web";
import { toast } from "somoto";

import { useAutoCaptions } from "@/components/genai/use-auto-captions";
import { templateForNewClips } from "@/components/clips/clip-templates";
import { tourShown } from "@/components/tour/editor-tour";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth";
import { useLayout } from "@/context/layout";
import { useProject } from "@/context/project";
import { useTimeline } from "@/context/timeline";
import { cutWithVideo } from "@/engine/close-gaps";
import { footageIn } from "@/engine/footage";
import { setHookCamera } from "@/engine/hook-camera";
import { useEditor } from "@/engine/hooks";
import { getEditHistory } from "@/engine/history";
import { TimelineSurface } from "@/engine/timeline/surface";
import { RULER_HEIGHT } from "@/engine/timeline";
import { cutSceneSeconds } from "@/lib/caption-cut";
import { sourceOfProject } from "@/lib/clip-of-project";
import { clipPictures } from "@/lib/clip-studio";
import { MOST_SHORT_SECONDS, planShort, shortNeeds, titleStyle, type ShortLooks, type ShortParts } from "@/lib/clip-short";
import { cameraIsTheStream } from "@/lib/facecam-find";
import { inGuestMode } from "@/lib/guest";
import { msg, t } from "@/lib/i18n";
import { playEnter, prefersLessMotion } from "@/lib/motion";
import { pictureClips } from "@/lib/scene-audio";

import type { ProjectRouteState } from "@/hooks/use-project-route";
import type { TimeRange } from "@/lib/caption-edit";
import type { Box } from "@/lib/stream-layouts";
import type { Entity, World } from "koota";

import type { AutoEditAsk } from "./auto-edit-dialog";
import type { ShortPiece, shortLayout } from "./short-steps";

const loadDialog = () => import("./auto-edit-dialog");
const AutoEditDialog = lazy(() => loadDialog().then((module) => ({ default: module.AutoEditDialog })));

/** `layout`: the one found for the video while the person chose. */
type Choosing = AutoEditAsk & { scene: Entity; camera: boolean; layout: ReturnType<typeof shortLayout> };

const [asked, setAsked] = createSignal(0);
const [running, setRunning] = createSignal(false);
/** The last short made here: its step in the history, and the one before it. */
const [last, setLast] = createSignal<{ world: World; step: object | null; before: object | null } | null>(null);

/** For the buttons that start it. It can be taken back until something else is changed. */
export function useShort() {
  const world = useWorld();
  const mine = () => (last()?.world === world ? last() : null);
  return {
    busy: running,
    made: () => !!mine() && getEditHistory(world).lastStep() === mine()!.step,
    make: () => void setAsked((count) => count + 1),
    undo: () => {
      const made = mine();
      if (made) getEditHistory(world).undoTo(made.before);
    },
  };
}

type StepId = "layout" | "watch" | "cuts" | "hook" | "kills" | "teammates" | "captions";
/** `share`: how much of it is done. */
type Step = { id: StepId; state: "next" | "now" | "done"; share: number };

// Entrances wait for `onMount`: started in a `ref`, before the element is on the page, they never leave their first, invisible frame.

/** On the cursor, for what it puts in or takes out. */
const STEPS: Partial<Record<StepId, string>> = {
  layout: msg("Layout"),
  cuts: msg("Quiet parts"),
  hook: msg("Hook"),
  kills: msg("Kills"),
  teammates: msg("Teammates"),
  captions: msg("Captions"),
};

/** Above the timeline. */
const SAYS: Record<StepId, string> = {
  layout: msg("Setting the layout"),
  watch: msg("Watching your clip"),
  cuts: msg("Cutting the quiet parts"),
  hook: msg("Adding a hook"),
  kills: msg("Adding your kills"),
  teammates: msg("Naming your teammates"),
  captions: msg("Adding captions"),
};
/** Each one's part of the progress, about as long as it takes. */
const PARTS: Record<StepId, number> = { layout: 1, watch: 6, cuts: 2, hook: 1.5, kills: 3, teammates: 2, captions: 1.5 };

type Spot = { x: number; y: number };

const nextFrame = () =>
  new Promise<number>((resolve) => {
    const late = setTimeout(() => resolve(performance.now()), NO_FRAME_MS);
    requestAnimationFrame(() => {
      clearTimeout(late);
      resolve(performance.now());
    });
  });

const eased = (share: number) => (share < 0.5 ? 4 * share ** 3 : 1 - (2 - 2 * share) ** 3 / 2);

const TRAVEL_MS = 340;
/** However short the clip, it's seen being watched. */
const LEAST_WATCHED_MS = 1000;
/** The view has to settle on a frame of another shape. */
const SETTLE_MS = 320;
/** The same kind of edit over and over gets faster, and never takes longer than this together. */
const MOST_REPEATING_MS = 3600;
const PIECE_MS = 640;
const CUT_MS = 860;
const BAND_MS = 240;
const LEAVES_MS = 220;
/** Cuts shown one by one; the rest go together. */
const SHOWN_CUTS = 5;
const MOST_LISTENING_MS = 90_000;
/** As long as the opening's zoom is seen moving, and its title read. */
const OPENING_SECONDS = 0.9;
/** In seconds: shorter than any caption shows. */
const MEASURES_EVERY = 0.2;
/** Into a piece, when it has come in and rests. */
const RESTS = 0.35;
/** A tab in the background draws no frames; the work goes on. */
const NO_FRAME_MS = 100;
const OPENS_WITHIN_MS = 30_000;

export function LiveShort() {
  const world = useWorld();
  const editor = useEditor();
  const timeline = useTimeline();
  const layout = useLayout();
  const auth = useAuth();
  const project = useProject();
  const location = useLocation<ProjectRouteState>();
  const navigate = useNavigate();
  const { captionScene, sceneWords } = useAutoCaptions();

  const [choosing, setChoosing] = createSignal<Choosing | null>(null);
  const [steps, setSteps] = createStore<Step[]>([]);
  const [cursor, setCursor] = createSignal<(Spot & { ms: number; shown: boolean; down: boolean }) | null>(null);
  const [band, setBand] = createSignal<(Box & { full: boolean }) | null>(null);
  const [leaving, setLeaving] = createSignal(false);
  const [carried, setCarried] = createSignal<{ url: string; width: number; height: number } | null>(null);
  const [bar, setBar] = createSignal<DOMRect | undefined>(undefined, { equals: (a, b) => a?.left === b?.left && a?.top === b?.top && a?.width === b?.width && a?.height === b?.height });
  let work: AbortController | undefined;
  onCleanup(() => work?.abort());
  /** From the first time it's asked for, so the popup isn't loaded before. */
  const opened = createMemo<boolean>((was) => was || !!choosing(), false);

  const computed = () => store(world, Computed);
  const fps = () => world.get(FrameRate)?.value || 30;
  const secondsOf = (scene: Entity) => (computed().end[scene.id()] ?? 0) / fps();
  const openScene = () => {
    const active = getActiveEntity(world);
    return active && isScene(active) ? active : null;
  };

  const begin = (id: StepId) => setSteps((step) => step.id === id, "state", "now");
  const reach = (id: StepId, share: number) => setSteps((step) => step.id === id, "share", share);
  /** Also for one there turned out to be nothing to do for. */
  const done = (id: StepId) => setSteps((step) => step.id === id, { state: "done", share: 1 });
  const doing = () => steps.find((step) => step.state === "now");
  /** Of the whole edit: some steps run side by side, and some turn out to have nothing to do. */
  const progress = () => steps.reduce((sum, step) => sum + PARTS[step.id] * step.share, 0) / steps.reduce((sum, step) => sum + PARTS[step.id], 0);

  // The panels glide to new sizes when the frame changes shape.
  let following = 0;
  const followBar = () => {
    setBar(document.querySelector("[data-timeline-bar]")?.getBoundingClientRect());
    following = requestAnimationFrame(followBar);
  };

  /** Everything it does to the video, as it's seen. `signal` stops it between any two moments. */
  const perform = async ({ scene, valorant = false, camera, layout: found }: Choosing, parts: ShortParts, looks: ShortLooks, signal: AbortSignal) => {
    const check = () => {
      signal.throwIfAborted();
      if (!scene.isAlive()) throw new DOMException("The video was closed", "AbortError");
    };
    const wait = async (ms: number) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      check();
    };
    /** `move` on every frame for `ms`, told how far along it is. */
    const during = async (ms: number, move: (share: number) => void) => {
      const since = performance.now();
      for (let share = 0; share < 1; ) {
        share = ms > 0 ? Math.min(1, ((await nextFrame()) - since) / ms) : 1;
        check();
        move(share);
      }
    };
    const still = prefersLessMotion();
    const travel = async (to: Spot, ms = TRAVEL_MS) => {
      setCursor((now) => ({ ...to, ms: still ? 0 : ms, shown: true, down: now?.down ?? false }));
      await wait(still ? 0 : ms);
    };
    const press = (down: boolean) => setCursor((now) => now && { ...now, down });
    const seek = (seconds: number) => setPlayhead(world, scene, seconds * fps());
    /** Runs the playhead over to `to` instead of jumping there. */
    const slide = (to: number, ms = TRAVEL_MS) => {
      const from = (computed().localTime[scene.id()] ?? 0) / fps();
      return during(still ? 0 : ms, (share) => seek(from + (to - from) * eased(share)));
    };
    const play = (from: number, seconds: number) => during(seconds * 1000, (share) => seek(from + share * seconds));
    const canvasRect = () => world.get(TimelineSurface)?.canvas?.getBoundingClientRect() ?? new DOMRect();
    const onRuler = (seconds: number): Spot => ({ x: timeline.frameToClient(seconds * fps()), y: canvasRect().top + RULER_HEIGHT / 2 });

    const [shorter, { talkerPictures }] = await Promise.all([import("./short-steps"), import("@/components/clips/make-short")]);
    signal.throwIfAborted();
    const captioned = !!shorter.sceneCaption(world, scene) && !shorter.captionsFailed(world, scene);
    const captions = parts.captions && !captioned && !inGuestMode();
    const needs = shortNeeds(parts);
    const reads = { kills: valorant && needs.kills, talks: valorant && needs.talks && (captioned || captions || parts.cuts) };
    const reading = reads.kills || reads.talks;
    /** Words only to cut by, for a video that gets no captions. */
    const listens = parts.cuts && !captioned && !captions && !inGuestMode();
    /** Where a box of the scene shows in the window. */
    const onScreen = (box: Box): Box => {
      const stage = (world.get(RenderSurface)?.canvas as HTMLCanvasElement | undefined)?.getBoundingClientRect() ?? new DOMRect();
      const placed = shorter.onStage(world, scene, box) ?? box;
      const from = worldToScreen(world, placed.x, placed.y);
      const to = worldToScreen(world, placed.x + placed.width, placed.y + placed.height);
      return { x: stage.left + from.x, y: stage.top + from.y, width: to.x - from.x, height: to.y - from.y };
    };
    const middle = ({ x, y, width, height }: Box): Spot => ({ x: x + width / 2, y: y + height / 2 });

    const unlaid = (parts.layout && shorter.needsLayout(world)) || !!looks.layout;
    const watching = reading || captions || listens || (captioned && parts.cuts);
    const ahead: StepId[] = [...(unlaid ? (["layout"] as const) : []), ...(watching ? (["watch"] as const) : []), ...(parts.cuts ? (["cuts"] as const) : []), ...(parts.opening || parts.title ? (["hook"] as const) : []), ...(valorant && parts.kills ? (["kills"] as const) : []), ...(valorant && parts.teammates && parts.captions && (captioned || captions) ? (["teammates"] as const) : []), ...(captions ? (["captions"] as const) : [])];
    setSteps(ahead.map((id) => ({ id, state: "next", share: 0 })));
    const button = document.querySelector("[data-make-short]")?.getBoundingClientRect() ?? new DOMRect(window.innerWidth / 2, window.innerHeight / 2);
    setCursor({ x: button.left + button.width / 2, y: button.top + button.height / 2, ms: 0, shown: true, down: false });
    editor.select([]);
    timeline.fit();

    let share = 0;
    let over = false;
    const seen = reading
      ? shorter.readShort(world, scene, reads, (next) => {
          signal.throwIfAborted();
          share = Math.max(share, next);
        }, signal)
      : Promise.resolve({ kills: [], talks: [] });
    const listened = async () => {
      const until = performance.now() + MOST_LISTENING_MS;
      for (let words = await shorter.captionedWords(world, scene); performance.now() < until; words = await shorter.captionedWords(world, scene)) {
        if (words) return words;
        await wait(250);
      }
      return [];
    };
    /** How tall each caption was as it went by. */
    const captionHalves: { at: number; half: number }[] = [];
    const watchThrough = async () => {
      await Promise.all([travel(onRuler(0)), slide(0)]);
      press(true);
      // Up to the last frame: past it there's nothing to show.
      const length = secondsOf(scene) - 1 / fps();
      const fastest = 1 / LEAST_WATCHED_MS;
      let speed = 0;
      let drawn = performance.now();
      for (let at = 0; at < 1 || !over; ) {
        const now = await nextFrame();
        check();
        const passed = Math.min(NO_FRAME_MS, now - drawn);
        drawn = now;
        const half = shorter.shownCaptionHalf(world, scene);
        if (half !== null) captionHalves.push({ at: at * length, half });
        // It follows how far the reading is, and speeds up and slows down gently however unevenly that goes.
        const ahead = (over || !reading ? 1 : Math.min(share, 0.97)) - at;
        const wanted = over ? Math.max(fastest * 0.5, ahead * 0.006) : ahead * 0.003;
        speed += (Math.min(fastest, wanted) - speed) * Math.min(1, passed * 0.005);
        at = Math.min(1, at + speed * passed);
        seek(at * length);
        reach("watch", at);
        if (!still) setCursor({ ...onRuler(at * length), ms: 0, shown: true, down: true });
      }
      press(false);
    };
    // The video turns into its layout while it's being watched. Its seconds stay the same.
    const prepare = async () => {
      if (unlaid) {
        begin("layout");
        const laid = await shorter.layOutShort(world, found, looks.layout, signal);
        editor.select([]);
        done("layout");
        if (laid) await wait(SETTLE_MS);
      }
      if (looks.grade) shorter.gradeShort(world, scene, looks.grade);
      if (captioned && parts.captions && looks.captions) shorter.dressCaptions(world, scene, looks.captions);
      const fresh = captions && (await captionScene(scene, looks.captions?.wear));
      signal.throwIfAborted();
      if (fresh && looks.captions) shorter.dressCaptions(world, scene, { ...looks.captions, wear: undefined });
      editor.select([]);
      if (listens) return { fresh, words: await sceneWords(scene) };
      const words = needs.words ? await listened() : [];
      // The toast has said why. A finished video doesn't keep an empty row for it.
      if (fresh && shorter.captionsFailed(world, scene)) shorter.removeCaptions(world, scene);
      return { fresh, words };
    };
    if (watching) begin("watch");
    const preparing = prepare();
    const read = Promise.all([seen, preparing]).finally(() => (over = true));
    // Told of once the watching is over.
    read.catch(() => {});
    try {
      if (watching) await watchThrough();
    } catch (error) {
      // What it's still putting in has to be there to be taken back.
      await preparing.catch(() => {});
      throw error;
    }
    const [{ kills, talks }, { fresh, words }] = await read;
    const pictures = await talkerPictures(parts.teammates ? talks : [], shorter.captionsWear(world, scene), looks.tag).catch(() => new Map());
    const { made, cuts } = planShort(secondsOf(scene), words, { kills, talks, camera }, pictures, titleStyle(templateForNewClips()?.hook, looks.title), parts, looks);
    const files = shorter.shortFiles(made);
    files.catch(() => {});
    done("watch");
    if (!parts.captions) shorter.removeCaptions(world, scene);
    // One that's changed is written anew.
    if (!parts.title || looks.title) shorter.removeTitle(world);
    if (!parts.opening) setHookCamera(world, null);

    if (cuts.length) {
      begin("cuts");
      const pace = Math.min(1, MOST_REPEATING_MS / (Math.min(cuts.length, SHOWN_CUTS) * CUT_MS));
      const options = cutWithVideo(world, scene);
      let gone = 0;
      const now = ([from, to]: TimeRange): TimeRange => [from - gone, to - gone];
      for (const [index, cut] of cuts.slice(0, SHOWN_CUTS).entries()) {
        const [from, to] = now(cut);
        const footage = new Set(footageIn(world, scene).map(({ entity }) => entity));
        const marks = world.get(TimelineSurface)?.clips.filter((mark) => footage.has(mark.clip)) ?? [];
        const canvas = canvasRect();
        const top = canvas.top + Math.min(...marks.map((mark) => mark.top), canvas.height);
        const bottom = Math.min(canvas.bottom, canvas.top + Math.max(...marks.map((mark) => mark.bottom), RULER_HEIGHT));
        const left = timeline.frameToClient(from * fps());
        const right = timeline.frameToClient(to * fps());
        const y = (top + bottom) / 2;
        await Promise.all([travel({ x: left, y }, TRAVEL_MS * pace), slide(from, TRAVEL_MS * pace)]);
        press(true);
        if (bottom > top) setBand({ x: left, y: top, width: right - left, height: bottom - top, full: false });
        await nextFrame();
        setBand((box) => box && { ...box, full: true });
        await travel({ x: right, y }, BAND_MS);
        press(false);
        await cutSceneSeconds(world, scene, [[from, to]], options);
        check();
        gone += to - from;
        reach("cuts", (index + 1) / Math.min(cuts.length, SHOWN_CUTS));
        // It closes along with the gap.
        setBand((box) => box && { ...box, full: false });
        await travel({ x: left, y }, BAND_MS);
        setBand(null);
      }
      const rest = cuts.slice(SHOWN_CUTS).map(now);
      if (rest.length) await cutSceneSeconds(world, scene, rest, options);
      timeline.fit();
      done("cuts");
    } else done("cuts");

    /** A moment of the cut video, in the seconds it was watched in. */
    const watchedAt = (seconds: number) => cuts.reduce((at, [from, to]) => (at >= from ? at + to - from : at), seconds);
    const halfAt = (from: number, to: number) => {
      const halves = captionHalves.filter(({ at }) => at >= watchedAt(from) && at <= watchedAt(to)).map(({ half }) => half);
      return halves.length ? Math.max(...halves) : null;
    };
    // Captions that came late weren't there to measure as it was watched, and a name sits right on the words.
    for (const { start, end } of clipPictures(made)) {
      for (let at = start; at < end; at += MEASURES_EVERY) {
        seek(at);
        await nextFrame();
        check();
        const half = shorter.shownCaptionHalf(world, scene);
        if (half !== null) captionHalves.push({ at: watchedAt(at), half });
      }
    }
    const { pieces, settleCaptions } = await shorter.shortPieces(world, scene, made, files, fresh || unlaid, parts.opening ? looks : { ...looks, opening: undefined }, halfAt);
    signal.throwIfAborted();
    const pace = Math.min(1, MOST_REPEATING_MS / (pieces.length * PIECE_MS));
    const place = async (piece: ShortPiece, landed: () => void) => {
      const box = onScreen(piece.box);
      const url = piece.file && URL.createObjectURL(piece.file);
      try {
        if (!still && url) setCarried({ url, width: box.width, height: box.height });
        await Promise.all([travel(piece.kind === "hook" ? { x: middle(box).x, y: box.y + box.height } : middle(box), TRAVEL_MS * pace), slide(piece.kind === "hook" ? piece.start : piece.start + RESTS, TRAVEL_MS * pace)]);
        press(true);
        await piece.put();
        check();
        landed();
        // Its own picture is up before the carried one goes.
        await wait(70);
        press(false);
        setCarried(null);
        // Long enough to see the hook's zoom, and a kill light the picture as it lands.
        await (piece.kind === "hook" ? play(piece.start, OPENING_SECONDS) : piece.kind === "kill" ? play(piece.start, 0.5) : play(piece.start + RESTS, 0.23 * pace));
      } finally {
        setCarried(null);
        if (url) URL.revokeObjectURL(url);
      }
    };
    settleCaptions();
    for (const [id, kind] of [["hook", "hook"], ["kills", "kill"], ["teammates", "teammate"]] as const) {
      const own = pieces.filter((piece) => piece.kind === kind);
      if (!own.length) {
        done(id);
        continue;
      }
      begin(id);
      for (const [index, piece] of own.entries()) {
        await place(piece, () => reach(id, (index + 0.5) / own.length));
        reach(id, (index + 1) / own.length);
      }
      done(id);
    }

    const first = fresh ? made.words.find((word) => word.start >= made.start) : undefined;
    if (first) {
      begin("captions");
      const at = Math.max(0, first.start - cuts.filter(([, to]) => to <= first.start).reduce((sum, [from, to]) => sum + to - from, 0));
      await travel(middle(onScreen({ x: 0, y: 0, width: scene.get(Computed)?.width ?? 1080, height: scene.get(Computed)?.height ?? 1920 })));
      await play(at, 1.2);
      done("captions");
    } else done("captions");

    const start = document.querySelector("[data-play]")?.getBoundingClientRect();
    if (start) {
      await Promise.all([travel({ x: start.left + start.width / 2, y: start.top + start.height / 2 }), slide(0)]);
      press(true);
      await wait(90);
    } else seek(0);
  };

  const ask = async () => {
    if (running() || choosing()) return;
    const scene = openScene();
    if (!scene || !(await pictureClips(world, scene)).length) return void toast(t("Add a video first"));
    if (secondsOf(scene) > MOST_SHORT_SECONDS) return void toast(t("Auto-edit works on videos up to 3 minutes long. Cut yours down first."));
    const [shorter, { mayBeValorant }, source] = await Promise.all([import("./short-steps"), import("@/components/clips/make-short"), sourceOfProject(auth.user()?.id, project.id()), loadDialog()]);
    const video = scene.isAlive() && (await shorter.shortVideo(world, scene));
    if (!video || running() || choosing()) return;
    stopPlayback(world, scene);
    const valorant = mayBeValorant(source);
    const camera = !!source && cameraIsTheStream(source.game ?? "");
    const has = shorter.shortHas(world, scene);
    const found = shorter.shortLayout(world);
    found.catch(() => {});
    setChoosing({
      scene,
      camera,
      layout: found,
      offer: shorter.shortOffer(world, valorant, camera),
      locked: has.captions || !inGuestMode() ? [] : ["captions", "cuts"],
      valorant,
      has,
      wears: shorter.captionsWear(world, scene),
      video: { ...video, found },
    });
  };

  const make = async (chosen: Choosing, parts: ShortParts, looks: ShortLooks) => {
    if (running()) return;
    setChoosing(null);
    setRunning(true);
    setLeaving(false);
    setSteps([]);
    setCursor(null);
    const history = getEditHistory(world);
    const holder = {};
    try {
      const { scene } = chosen;
      if (!scene.isAlive()) return;
      if (!layout.uiVisible()) layout.toggleUI();
      layout.showSection("timeline");
      layout.setTimelineMinimized(false);
      stopPlayback(world, scene);
      work = new AbortController();
      history.beginGesture(holder);
      const before = history.lastStep();
      try {
        await perform(chosen, parts, looks, work.signal);
        history.endGesture(holder);
        const step = history.lastStep();
        if (step === before) return void toast(t("This video has everything already"));
        setLast({ world, step, before });
        togglePlayback(world, scene);
      } catch (error) {
        history.endGesture(holder);
        if (!scene.isAlive()) return;
        history.undoTo(before);
        setPlayhead(world, scene, 0);
        throw error;
      }
    } catch (error) {
      if (!work?.signal.aborted) toast.error(t("Couldn't finish the edit"), { description: (error as Error).message });
    } finally {
      setRunning(false);
      setBand(null);
      setCarried(null);
      setLeaving(true);
      setTimeout(() => {
        if (running()) return;
        setLeaving(false);
        setSteps([]);
        setCursor(null);
      }, LEAVES_MS);
    }
  };

  createEffect(on(asked, () => void ask(), { defer: true }));

  // Asked for where the clip was opened from.
  onMount(async () => {
    const { makeShort, ...state } = location.state ?? {};
    if (!makeShort) return;
    navigate(location.pathname + location.search, { replace: true, state, scroll: false });
    let gone = false;
    onCleanup(() => (gone = true));
    for (const until = performance.now() + OPENS_WITHIN_MS; !gone && performance.now() < until; ) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      const scene = openScene();
      const ready = !tourShown() && scene && footageIn(world, scene).length > 0 && world.get(TimelineSurface)?.clips.length;
      if (!gone && ready) return void ask();
    }
  });

  createEffect(() => document.documentElement.toggleAttribute("data-live-short", running() && steps.length > 0));
  onCleanup(() => document.documentElement.removeAttribute("data-live-short"));

  // The editor is its alone while it works; a question it asks can still be answered.
  createEffect(() => {
    if (!running()) return;
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector("[role=dialog], [role=alertdialog]")) return;
      event.stopImmediatePropagation();
      if (event.key === "Escape") work?.abort();
      else if (!event.metaKey && !event.ctrlKey && event.key !== "Tab" && event.key !== "Enter" && event.key !== " ") event.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    followBar();
    onCleanup(() => {
      window.removeEventListener("keydown", onKey, true);
      cancelAnimationFrame(following);
    });
  });

  return (
    <>
      <Show when={opened()}>
        {/* Its own, or the whole editor would go blank while the popup loads. */}
        <Suspense>
          <AutoEditDialog ask={choosing()} onGo={(parts, looks) => void make(choosing()!, parts, looks)} onClose={() => setChoosing(null)} />
        </Suspense>
      </Show>
      <Show when={steps.length > 0}>
        <Portal>
          <div class="fixed inset-0 z-40 cursor-default touch-none select-none transition-opacity" classList={{ "pointer-events-none opacity-0": leaving() }} style={{ "transition-duration": `${LEAVES_MS}ms` }}>
            <Show when={bar()}>
              {(rect) => (
                <div class="absolute flex items-center gap-4 bg-background pr-2 pl-4 text-xs" style={{ left: `${rect().left}px`, top: `${rect().top}px`, width: `${rect().width}px`, height: `${rect().height}px` }} ref={(strip) => onMount(() => playEnter(strip, 0))}>
                  {/* As wide as the longest of them, so the track keeps still. */}
                  <span class="grid shrink-0 items-center text-foreground" aria-hidden="true">
                    <For each={steps}>{(step) => <span class="invisible col-start-1 row-start-1">{t(SAYS[step.id])}</span>}</For>
                    <Show when={doing()?.id ?? steps.findLast((step) => step.state === "done")?.id} keyed>
                      {(id) => <span class="col-start-1 row-start-1" ref={(words) => onMount(() => playEnter(words, 5, { ms: 200 }))}>{t(SAYS[id])}</span>}
                    </Show>
                  </span>
                  <span class="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/10" aria-hidden="true">
                    <span class="block size-full origin-left rounded-full bg-primary transition-transform duration-300 ease-out" style={{ transform: `scaleX(${progress()})` }} />
                  </span>
                  <span class="w-9 shrink-0 text-right text-muted-foreground tabular-nums">{Math.floor(progress() * 100 + 1e-6)}%</span>
                  <Button variant="secondary" class="h-7 shrink-0 px-2.5" onClick={() => work?.abort()}>
                    {t("Stop")}
                  </Button>
                </div>
              )}
            </Show>
            <span class="sr-only" role="status">{doing() ? t(SAYS[doing()!.id]) : ""}</span>
            <Show when={band()}>
              {(box) => (
                <div
                  class="pointer-events-none absolute origin-left rounded-md bg-foreground/25 ring-2 ring-foreground/80 ring-inset transition-transform ease-out"
                  style={{ left: `${box().x}px`, top: `${box().y}px`, width: `${box().width}px`, height: `${box().height}px`, transform: `scaleX(${box().full ? 1 : 0})`, "transition-duration": `${BAND_MS}ms` }}
                />
              )}
            </Show>
            <Show when={cursor()}>
              {(at) => (
                <div
                  class="pointer-events-none absolute top-0 left-0 will-change-transform"
                  style={{ transform: `translate(${at().x}px, ${at().y}px)`, transition: at().ms ? `transform ${at().ms}ms cubic-bezier(0.45, 0, 0.15, 1)` : "none" }}
                  aria-hidden="true"
                >
                  <Show when={carried()} keyed>
                    {(picture) => (
                      <img
                        src={picture.url}
                        alt=""
                        class="absolute max-w-none drop-shadow-lg"
                        style={{ width: `${picture.width}px`, height: `${picture.height}px`, left: `${-picture.width / 2}px`, top: `${-picture.height / 2}px` }}
                        ref={(image) => onMount(() => image.animate([{ opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1 }], { duration: 200, easing: "cubic-bezier(0.2, 0, 0, 1)" }))}
                      />
                    )}
                  </Show>
                  <div class="absolute -top-0.5 -left-0.5 origin-top-left transition-transform duration-100" style={{ transform: at().down ? "scale(0.9)" : "none" }}>
                    <svg viewBox="0 0 20 22" class="h-[26px] w-[23px] drop-shadow-sm">
                      <path d="M2 2l5.2 16.2 3-6.6 6.8-2.6z" class="fill-primary stroke-white" stroke-width="1.6" stroke-linejoin="round" />
                    </svg>
                    <Show when={STEPS[doing()?.id ?? "watch"]}>
                      {(name) => <span class="absolute top-[22px] left-[17px] rounded-md bg-primary px-2 py-1 text-xs leading-none font-medium whitespace-nowrap text-primary-foreground shadow-sm">{t(name())}</span>}
                    </Show>
                  </div>
                </div>
              )}
            </Show>
          </div>
        </Portal>
      </Show>
    </>
  );
}
