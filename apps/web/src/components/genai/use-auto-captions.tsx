/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createEffect, createSignal } from "solid-js";
import { Captions, authoredElement } from "@plan.video/reconciler";
import { Caption, FrameRate, getEntityTree, setPlayhead } from "@plan.video/runtime";
import { useWorld } from "@plan.video/koota-solid";
import { useAuth } from "@/context/auth";
import { useEditor } from "@/engine/hooks";
import { captionsSpent, showCaptionsOut } from "@/lib/caption-allowance";
import { nextCaptionLook, pickedCaptionStyle } from "@/components/sidebar-left/scene-captions";
import { captionBrandStyle, loadCaptionStyles } from "@/lib/caption-brand";
import { applyCaptionLook } from "@/lib/caption-look";
import { DEFAULT_CAPTION_TEMPLATE, type CaptionTemplate } from "@/lib/caption-templates";
import { writeHeard, writeLine } from "@/lib/caption-parts";
import { chooseCaptionTracks } from "@/lib/caption-track";
import { inGuestMode } from "@/lib/guest";
import { clipSpan, sceneAudioTracks, speechClips } from "@/lib/scene-audio";
import { CaptionsRanOut } from "@/lib/transcribe";
import { hearClips } from "@/utils/gen-ai";
import { newCaptionWords } from "@/components/sidebar-right/inspector/caption-types";
import { t } from "@/lib/i18n";
import { toast } from "somoto";

import type { TranscriptWord } from "@plan.video/assets";
import type { Entity } from "koota";

/** The clips being listened to for captions of their own. The words join the video's captions once all are heard. */
const [hearing, setHearing] = createSignal<{ scene: Entity; stop(): void } | null>(null);
export const hearingClips = (scene: Entity | null) => (hearing()?.scene === scene ? hearing() : null);

// Track 1 is written as no choice, so it shares the transcript captions made before tracks could be picked.
const trackChoice = (tracks: number[]) => (tracks.length > 1 ? tracks : tracks[0]! > 1 ? tracks[0] : undefined);

export function useAutoCaptions() {
  const world = useWorld();
  const editor = useEditor();
  const auth = useAuth();

  createEffect(() => loadCaptionStyles(auth.ownerId()));

  /** A template picked in the Captions tab wins over the saved brand style. */
  const insertFresh = (scene: Entity, template: CaptionTemplate | undefined, words: { src: string } | { seed: number; audioTrack?: number | number[] }): Entity | null => {
    const { look, preset, colors } = template ?? DEFAULT_CAPTION_TEMPLATE;
    const [entity] = editor.insertElement(scene, () => (
      <Captions {...words} look={look} preset={preset} colors={colors} words={newCaptionWords(preset)} />
    ));
    if (!entity) {
      toast.error(t("Could not add captions"), {
        description: t("Open a project first."),
      });
      return null;
    }
    const brand = template ? null : (nextCaptionLook(world) ?? captionBrandStyle());
    if (!brand) return entity;
    // A style saved before the words setting existed would put one word at a time back.
    const most = "words" in brand.props ? undefined : newCaptionWords(brand.props.preset as string | undefined);
    applyCaptionLook(world, editor, entity, most === undefined ? brand : { ...brand, props: { ...brand.props, words: most } });
    return entity;
  };

  const captionSceneNow = async (scene: Entity, template?: CaptionTemplate): Promise<boolean> => {
    const existing = getEntityTree(world, scene).find(
      (entity) => entity !== scene && entity.has(Caption),
    );

    // A new take: a fresh seed re-transcribes the scene, on the track it was heard on.
    if (existing && authoredElement(existing)?.props.src === undefined) {
      editor.editProperty(existing, "seed", Date.now());
      editor.select(existing);
      return true;
    }

    // Asked before anything is heard, so the hours aren't spent on the wrong track first.
    const tracks = await chooseCaptionTracks(await sceneAudioTracks(world, scene).catch(() => []));
    if (tracks === null) return false;
    const audioTrack = trackChoice(tracks);
    if (existing?.isAlive()) {
      // It shows a file: subtitles, one clip's words or typed lines. Without the file it listens to the video.
      editor.editProperty(existing, "seed", Date.now());
      editor.editProperty(existing, "audioTrack", audioTrack ?? false);
      editor.editProperty(existing, "src", false);
      editor.select(existing);
      return true;
    }
    return insertFresh(scene, template, { seed: Date.now(), ...(audioTrack === undefined ? {} : { audioTrack }) }) !== null;
  };

  const captionClipsNow = async (scene: Entity, clips: ReadonlySet<Entity>, template?: CaptionTemplate): Promise<boolean> => {
    const tracks = await chooseCaptionTracks(await sceneAudioTracks(world, scene, clips).catch(() => []));
    if (tracks === null || hearing()) return false;
    let stopped = false;
    const take = { scene, stop: () => { stopped = true; setHearing(null); } };
    setHearing(take);
    try {
      const found = await speechClips(world, scene, clips);
      const heard = await hearClips(found, tracks);
      if (stopped || !scene.isAlive()) return false;
      if (heard.transcript.length === 0) throw new Error(t("No speech detected. The audio does not appear to contain recognizable speech."));
      return await writeHeard(world, scene, heard, found.map(clipSpan), (src) => insertFresh(scene, template, { src }));
    } catch (error) {
      // The dialog has said it already.
      if (!stopped && !(error instanceof CaptionsRanOut)) toast.error(t("Caption generation failed"), { description: error instanceof Error ? error.message : undefined });
      return false;
    } finally {
      if (hearing() === take) setHearing(null);
    }
  };

  let checking = false;
  /** Told before an empty caption element goes in. A failed read lets it through to the server. */
  const whenHoursLeft = async (run: () => Promise<boolean>): Promise<boolean> => {
    const userId = auth.user()?.id;
    if (!userId || inGuestMode()) return run();
    if (checking) return false;
    checking = true;
    try {
      const out = await captionsSpent(userId, auth.accessLevel()).catch(() => null);
      if (out) {
        showCaptionsOut(out);
        return false;
      }
    } finally {
      checking = false;
    }
    return run();
  };

  /**
   * Adds captions, or takes the words again if the scene has some. With `clips`, only what's said in those, and the rest
   * of the captions stay. False when it didn't: no hours left, or the person backed out.
   */
  const captionScene = (scene: Entity, template?: CaptionTemplate, clips?: readonly Entity[]): Promise<boolean> =>
    whenHoursLeft(() => (clips ? captionClipsNow(scene, new Set(clips), template) : captionSceneNow(scene, template)));

  /** What's said in the video, without captions of it. Empty when it couldn't be heard: no hours left, or the person backed out. */
  const sceneWords = async (scene: Entity): Promise<TranscriptWord[]> => {
    let words: TranscriptWord[] = [];
    await whenHoursLeft(async () => {
      const tracks = await chooseCaptionTracks(await sceneAudioTracks(world, scene).catch(() => []));
      if (tracks === null) return false;
      const { transcript } = await hearClips(await speechClips(world, scene), tracks);
      words = transcript.flatMap((segment) => segment.words);
      return true;
    }).catch((error: unknown) => void console.warn("[captions] the video couldn't be heard", error));
    return words;
  };

  /** Adds a typed line at the playhead, which moves to its end for the next one. */
  const captionLine = async (scene: Entity, text: string): Promise<boolean> => {
    const end = await writeLine(world, scene, text, (src) => insertFresh(scene, pickedCaptionStyle() ?? undefined, { src }));
    if (end === null) return false;
    setPlayhead(world, scene, end * (world.get(FrameRate)?.value ?? 30));
    return true;
  };

  return { captionScene, sceneWords, captionLine };
}
