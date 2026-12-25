/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useTrait, useWorld } from "@plan.video/koota-solid";
import { Playback, getActiveEntity, togglePlayback } from "@plan.video/runtime";
import MicIcon from "lucide-solid/icons/mic";
import { Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { toast } from "somoto";

import { LEAST_SECONDS, openMicrophone, wavOf } from "@/components/clips/clip-record-voice";
import { recordAsked } from "@/components/editor/editor-view";
import { Button } from "@/components/ui/button";
import { useTimelineIndex } from "@/engine/hooks";
import { insertAsset } from "@/engine/insert-asset";
import { useLibrary } from "@/engine/library";
import { insertTarget } from "@/engine/new-scene";
import { t } from "@/lib/i18n";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Records the person's voice over the video as it plays, and puts it where they started. */
export function RecordVoiceButton() {
  const world = useWorld();
  const library = useLibrary();
  const index = useTimelineIndex();
  const playback = useTrait(createMemo(() => index().root), Playback);
  const [elapsed, setElapsed] = createSignal<number | null>(null);
  const [busy, setBusy] = createSignal(false);
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  const release = () => {
    clearInterval(timer);
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    setElapsed(null);
  };
  onCleanup(() => {
    if (recorder?.state === "recording") {
      recorder.onstop = null;
      recorder.stop();
    }
    release();
  });

  const start = async () => {
    const scene = getActiveEntity(world);
    const lib = library();
    if (busy()) return;
    if (!lib) return void toast(t("Open a project first."));
    setBusy(true);
    stream = await openMicrophone();
    setBusy(false);
    if (!stream || scene?.isAlive() === false) return release();

    const target = insertTarget(world);
    const chunks: Blob[] = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data);
    recorder.onstop = async () => {
      release();
      setBusy(true);
      try {
        const { file, seconds } = await wavOf(new Blob(chunks, { type: recorder?.mimeType || "audio/webm" }));
        if (seconds < LEAST_SECONDS) return;
        const asset = await lib.store(file, { name: `${t("Your voice")}.wav` });
        const parent = target.scene();
        if (parent) insertAsset(world, asset, { parent, start: target.start });
      } catch (error) {
        toast.error(t("Your recording couldn't be added"), { description: (error as Error).message });
      } finally {
        setBusy(false);
      }
    };
    recorder.start();
    const from = performance.now();
    setElapsed(0);
    timer = setInterval(() => setElapsed((performance.now() - from) / 1000), 200);
    if (scene && !playback()?.playing) togglePlayback(world, scene);
  };

  createEffect(on(recordAsked, () => elapsed() === null && void start(), { defer: true }));

  const stop = () => {
    if (recorder?.state === "recording") recorder.stop();
    const scene = index().root;
    if (scene && playback()?.playing) togglePlayback(world, scene);
  };

  // The video reaching its end, or being paused, ends the recording too.
  createEffect(on(() => playback()?.playing, (playing, was) => was && !playing && elapsed() !== null && stop(), { defer: true }));

  return (
    <Show
      when={elapsed() !== null}
      fallback={
        <Button variant="ghost" class="shrink-0 gap-1.5 px-2 text-foreground hover:text-foreground" title={t("Record your voice from the playhead, as the video plays")} disabled={busy()} onClick={() => void start()}>
          <MicIcon class="size-3.5" stroke-width={2} />
          <span class="@max-2xl:hidden">{t("Record")}</span>
        </Button>
      }
    >
      <Button variant="destructive" class="shrink-0 gap-1.5 px-2 tabular-nums" onClick={stop}>
        <span class="size-2 rounded-xs bg-current" aria-hidden="true" />
        {t("Stop")} {clock(elapsed() ?? 0)}
      </Button>
    </Show>
  );
}
