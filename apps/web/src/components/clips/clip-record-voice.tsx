/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The person's own voice, recorded over the clip as it plays and placed where the recording started.

import Mic from "lucide-solid/icons/mic";
import { Show, createEffect, createSignal, on, onCleanup } from "solid-js";
import { toast } from "somoto";

import { encodeWav } from "@/lib/clip-audio";
import { isSpoken, VOICEOVER_VOLUME, type ClipSoundEffect } from "@/lib/clip-sound-effects";
import { clock, newImageId, type ClipEdit } from "@/lib/clip-studio";
import { keepFile } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";

type RecordProps = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The playhead, in broadcast seconds. */
  at: number;
  playing: boolean;
  onPlay(play: boolean): void;
  class: string;
};

/** Shorter than this is a click on the button, not something said. */
export const LEAST_SECONDS = 0.3;

/** The recording as a WAV, which every browser and the editor read; it also gives its exact length. */
export async function wavOf(blob: Blob): Promise<{ file: File; seconds: number }> {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const channels = Array.from({ length: Math.min(2, decoded.numberOfChannels) }, (_, c) => decoded.getChannelData(c));
    return { file: new File([encodeWav(channels, decoded.sampleRate)], "voice.wav", { type: "audio/wav" }), seconds: decoded.duration };
  } finally {
    void context.close();
  }
}

/** Asks for the microphone; null once the person is told why there isn't one. */
export async function openMicrophone(): Promise<MediaStream | null> {
  try {
    // Echo cancellation keeps the video's own sound, playing from the speakers, out of the recording.
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (error) {
    const denied = (error as Error)?.name === "NotAllowedError";
    toast(denied ? t("Allow the microphone to record your voice") : t("No microphone was found"), {
      description: denied ? t("Your browser asked for it. Allow it in the address bar, then press Record again.") : t("Plug one in, or pick it in your computer's sound settings."),
    });
    return null;
  }
}

export function RecordVoice(props: RecordProps) {
  const [recording, setRecording] = createSignal<{ startedAt: number; at: number } | null>(null);
  const [elapsed, setElapsed] = createSignal(0);
  const [saving, setSaving] = createSignal(false);
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  const release = () => {
    clearInterval(timer);
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
  };
  onCleanup(() => {
    if (recorder?.state === "recording") {
      recorder.onstop = null;
      recorder.stop();
    }
    release();
  });

  // At the very end, playing starts again from the top, and so does the voice.
  const startAt = () => (props.at >= props.clip.end - 0.1 ? props.clip.start : Math.round(Math.max(props.clip.start, props.at) * 100) / 100);

  const start = async () => {
    if (recording() || saving()) return;
    stream = await openMicrophone();
    if (!stream) return;
    const clipId = props.clip.id;
    const at = startAt();
    const chunks: Blob[] = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data);
    recorder.onstop = () => {
      release();
      setRecording(null);
      void keep(new Blob(chunks, { type: recorder?.mimeType || "audio/webm" }), clipId, at);
    };
    recorder.start();
    setElapsed(0);
    setRecording({ startedAt: performance.now(), at });
    timer = setInterval(() => setElapsed((performance.now() - recording()!.startedAt) / 1000), 200);
    props.onPlay(true);
  };

  const stop = () => {
    if (recorder?.state === "recording") recorder.stop();
    if (props.playing) props.onPlay(false);
  };

  // The clip reaching its end, or being paused, ends the recording too.
  createEffect(on(() => props.playing, (playing, was) => was && !playing && recording() && stop(), { defer: true }));

  const keep = async (blob: Blob, clipId: string, at: number) => {
    setSaving(true);
    try {
      const { file, seconds } = await wavOf(blob);
      if (seconds < LEAST_SECONDS) return;
      const id = newImageId();
      await keepFile(id, file);
      props.update((clip) => {
        if (clip.id !== clipId) return;
        const entry: ClipSoundEffect = { id: newImageId(), at, volume: clip.effects?.find(isSpoken)?.volume ?? VOICEOVER_VOLUME, file: id, name: t("Your voice"), seconds: Math.round(seconds * 100) / 100, recorded: true };
        clip.effects = [...(clip.effects ?? []), entry];
      });
    } catch (error) {
      toast.error(t("Your recording couldn't be added"), { description: (error as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Show
      when={recording()}
      fallback={
        <button type="button" class={props.class} disabled={saving()} title={t("Record your voice at {time}", { time: clock(startAt() - props.clip.start, true) })} onClick={() => void start()}>
          <Mic class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span class="truncate">{t("Record voice")}</span>
        </button>
      }
    >
      <button type="button" class={`${props.class} bg-destructive! text-white! hover:bg-destructive/90!`} onClick={stop}>
        <span class="mx-1 size-2 shrink-0 rounded-full bg-current" aria-hidden="true" />
        <span class="truncate">{t("Stop")}</span>
        <span class="ml-auto tabular-nums opacity-80">{clock(elapsed(), true)}</span>
      </button>
    </Show>
  );
}
