/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { captionTracksFor, rememberedCaptionTracks } from "@/lib/caption-track";
import { quietVoices, voiceLevels } from "@/lib/caption-voices";
import { audioTrackNames, extractSpeechWav } from "@/lib/clip-audio";
import { captionTracksOf, putTrackHeard, type ClipEdit, type TrackHeard } from "@/lib/clip-studio";
import { snapToSpeech } from "@/lib/speech-timing";
import { transcribeAudio } from "@/lib/transcribe";

import type { StreamVideo } from "@/lib/stream-clips";

import type { ClipMedia } from "./clip-media";

/**
 * What one of the upload's audio tracks says over the clip, broadcast time, or its main one's with none. The clip's whole
 * range is heard, so trims and cuts have the words later.
 */
export async function listenToTrack(video: StreamVideo, clip: ClipEdit, loaded: ClipMedia, track: number | undefined): Promise<TrackHeard> {
  const { range } = clip;
  const speech = await extractSpeechWav(loaded.file, loaded.at(range.start), loaded.at(range.end), track);
  if (!speech) return { words: [], quiet: [] };
  const { language, game, title } = clip.video ?? video;
  const heard = snapToSpeech(await transcribeAudio(speech.wav, { language, about: [game, title, loaded.file.name] }), speech.envelope);
  const shift = range.start - loaded.at(range.start) + speech.mediaStart;
  const words = heard.flatMap((segment) => segment.words).map((word) => ({ ...word, start: Math.round((word.start + shift) * 1000) / 1000, end: Math.round((word.end + shift) * 1000) / 1000 }));
  return { words, quiet: [...quietVoices(voiceLevels(heard, speech.envelope))] };
}

/** Puts what `tracks` say in place of the clip's words; its main track's with none. */
export function putHeard(clip: ClipEdit, heard: TrackHeard[], tracks: number[] | undefined): void {
  clip.words = [];
  heard.forEach((entry, index) => putTrackHeard(clip, entry, tracks?.[index]));
  clip.heard = true;
}

/** The change that gives a clip nobody has listened to its words, on the tracks picked for it, or the ones used last time. */
export async function listenToClip(video: StreamVideo, clip: ClipEdit, loaded: ClipMedia): Promise<(clip: ClipEdit) => void> {
  const count = captionTracksOf(clip) || !clip.file ? 1 : (await audioTrackNames(loaded.file)).length;
  const tracks = captionTracksOf(clip) ?? (count > 1 ? (captionTracksFor(count, rememberedCaptionTracks()) ?? [1]) : undefined);
  const heard = await Promise.all((tracks ?? [undefined]).map((track) => listenToTrack(video, clip, loaded, track)));
  return (edit) => putHeard(edit, heard, tracks);
}
