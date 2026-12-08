/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Typed words read aloud by a voice, for the editor and Clip Studio. services/transcribe holds the key.

import { createSignal } from "solid-js";

import { captionTime, captionsResetDay } from "@/lib/caption-allowance";
import { askForAccount, inGuestMode } from "@/lib/guest";
import { language, msg, t } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";

export type Voice = { id: string; name: string; description: string };

/** VOICES in services/transcribe/voice.mjs must match. */
export const VOICES: Voice[] = [
  { id: "TX3LPaxmHKxFdv7VOQHJ", name: "Liam", description: msg("Energetic, social media creator.") },
  { id: "cgSgspJ2msm6clMCkdW9", name: "Jessica", description: msg("Playful, bright, warm.") },
  { id: "nPczCjzI2devNBz1zQrb", name: "Brian", description: msg("Deep, resonant, comforting.") },
  { id: "FGY2WhTYpPnrIDTdsKH5", name: "Laura", description: msg("Enthusiast, quirky attitude.") },
  { id: "IKne3meq5aSn9XLyUdCD", name: "Charlie", description: msg("Deep, confident, energetic.") },
  { id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah", description: msg("Mature, reassuring, confident.") },
  { id: "JBFqnCBsd6RMkjVDRZzb", name: "George", description: msg("Warm, captivating storyteller.") },
  { id: "Xb7hH8MSUJpSbSDYk0k2", name: "Alice", description: msg("Clear, engaging educator.") },
];

export const voiceOf = (id: string | undefined): Voice => VOICES.find((voice) => voice.id === id) ?? VOICES[0]!;

const VOICE_KEY = "plan.video.voice";

/** The voice last picked on this device, in either editor; the first one before any was. */
export function lastVoice(): string {
  try {
    return voiceOf(localStorage.getItem(VOICE_KEY) ?? undefined).id;
  } catch {
    return VOICES[0]!.id;
  }
}

export function rememberVoice(id: string) {
  try {
    localStorage.setItem(VOICE_KEY, id);
  } catch {
    // Kept for this visit only.
  }
}

/** Per request, as services/transcribe allows. */
export const MOST_VOICE_CHARACTERS = 1000;
/** services/transcribe counts characters and tells plans minutes at this rate. */
const CHARACTERS_A_MINUTE = 1000;

/** `start`/`end`: seconds into the voice. */
export type VoiceWord = { text: string; start: number; end: number };
export type Spoken = { file: File; words: VoiceWord[]; seconds: number };

/** Signed out, out of minutes, or the server said no: the message says which, in the person's language. */
export class VoiceRefused extends Error {
  /** `asked`: a guest was shown the account dialog, which says it already. */
  constructor(message: string, readonly spent = false, readonly asked = false) {
    super(message);
  }
}

function refusal(status: number, payload: Record<string, unknown> | null): VoiceRefused {
  const code = payload?.code;
  const allowance = typeof payload?.allowance === "number" ? payload.allowance / CHARACTERS_A_MINUTE : null;
  if (status === 402 && code === "voice_short" && typeof payload?.left === "number") {
    return new VoiceRefused(t("That's longer than the {left} of voiceover left this month. Shorten it, or wait until {date}.", { left: captionTime((payload.left / CHARACTERS_A_MINUTE) * 60), date: captionsResetDay() }), true);
  }
  if (status === 402 && allowance !== null) {
    return payload?.trial
      ? new VoiceRefused(t("You've used the {minutes} of voiceover in your free trial. Your plan's full minutes start when the trial ends.", { minutes: captionTime(allowance * 60) }), true)
      : new VoiceRefused(t("You've used this month's {minutes} of voiceover. It comes back on {date}.", { minutes: captionTime(allowance * 60), date: captionsResetDay() }), true);
  }
  return new VoiceRefused(typeof payload?.error === "string" ? payload.error : t("The voice couldn't be made ({status}).", { status }));
}

const made = new Map<string, Promise<Spoken>>();

/** The same words in the same voice are made once a session: listening first and adding after costs once. */
export function speak(text: string, voice: string): Promise<Spoken> {
  const words = text.replace(/\s+/g, " ").trim();
  const key = `${voice}\n${words}`;
  let promise = made.get(key);
  if (!promise) {
    promise = speakNow(words, voice);
    made.set(key, promise);
    promise.catch(() => made.delete(key));
  }
  return promise;
}

async function speakNow(text: string, voice: string): Promise<Spoken> {
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  if (!session) {
    if (inGuestMode()) askForAccount({ reason: "voiceover" });
    throw new VoiceRefused(t("Sign in to make a voiceover."), false, inGuestMode());
  }
  let response: Response;
  try {
    response = await fetch("/api/transcribe/voice", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ text, voice }),
    });
  } catch {
    throw new VoiceRefused(t("Couldn't reach the voice service. Try again in a moment."));
  }
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || typeof payload?.audio !== "string") {
    throw refusal(response.status, payload);
  }
  const bytes = Uint8Array.from(atob(payload.audio), (char) => char.charCodeAt(0));
  const words = (Array.isArray(payload.words) ? payload.words : []) as VoiceWord[];
  const seconds = typeof payload.seconds === "number" && payload.seconds > 0 ? payload.seconds : (words.at(-1)?.end ?? 0);
  return { file: new File([bytes], `${voiceFileName(text)}.mp3`, { type: "audio/mpeg" }), words, seconds };
}

/** "Voiceover – Wait for it", from the first few words. */
export function voiceFileName(text: string): string {
  const opening = text.replace(/[\\/:*?"<>|]+/g, "").split(/\s+/).slice(0, 5).join(" ").slice(0, 40).trim();
  return opening ? `${t("Voiceover")} – ${opening}` : t("Voiceover");
}

/** Minutes a month by user_data.access_level; MONTHLY_MINUTES in services/transcribe/voice.mjs must match. */
const VOICE_MINUTES: Record<number, number> = { 1: 1, 2: 20, 3: 50, 4: 100 };
const TRIAL_VOICE_MINUTES = 5;

export const voiceAllowance = (level: number, trial: boolean) => (trial ? TRIAL_VOICE_MINUTES : (VOICE_MINUTES[Math.min(4, Math.max(1, Math.trunc(level) || 1))] ?? 1)) * CHARACTERS_A_MINUTE;

/** Characters read aloud this month; voice_usage is keyed by UTC month, as services/transcribe counts it. */
export async function voiceCharactersUsed(userId: string): Promise<number> {
  if (!supabase) return 0;
  const { data, error } = await supabase.from("voice_usage").select("characters").eq("user_id", userId).eq("month", `${new Date().toISOString().slice(0, 7)}-01`).maybeSingle();
  if (error) throw error;
  return Number(data?.characters ?? 0);
}

/** As seconds of speech, for showing beside other time allowances. */
export const voiceSeconds = (characters: number) => (characters / CHARACTERS_A_MINUTE) * 60;

const sampler = typeof Audio === "undefined" ? null : new Audio();
const [sampling, setSampling] = createSignal<string | null>(null);

/** The voice whose sample is playing. */
export const voiceSampling = sampling;

/** Plays a voice saying one line in the person's language; again stops it. Samples cost nothing and need no account. */
export function toggleVoiceSample(voice: string) {
  if (!sampler) return;
  if (sampling() === voice) return stopVoiceSample();
  // `v` changes with the voice model, so browsers drop samples they kept for a month from the old one.
  sampler.src = `/api/transcribe/voice/sample?voice=${encodeURIComponent(voice)}&lang=${encodeURIComponent(language())}&v=v4-turbo`;
  sampler.onended = () => setSampling(null);
  sampler.onerror = () => setSampling(null);
  setSampling(voice);
  void sampler.play().catch(() => setSampling(null));
}

export function stopVoiceSample() {
  sampler?.pause();
  setSampling(null);
}
