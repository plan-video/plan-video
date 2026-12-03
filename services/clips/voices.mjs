// Voices in a transcribed stretch: which are quiet, measured from the WAV that was sent. In gameplay
// the mic is the loudest thing; the game's announcer and teammates on voice chat sit well under it.

const FRAME_SECONDS = 0.01;
const FLOOR_DB = -100;
/** The same rule as the editor's captions (apps/web/src/lib/caption-voices.ts). */
const QUIET_DB = 4;
/** A voice that says less than this share of the most talkative one's words can't set the level. */
const MIN_SHARE = 0.25;

/** 10 ms levels in dB below full scale of a 16-bit mono WAV with a plain 44-byte header. */
export function frameLevels(wav) {
  if (!wav || wav.length <= 44) return { step: FRAME_SECONDS, levels: new Float32Array(0) };
  const rate = wav.readUInt32LE(24) || 16000;
  const size = Math.max(1, Math.round(rate * FRAME_SECONDS));
  const samples = Math.floor((wav.length - 44) / 2);
  const levels = new Float32Array(Math.floor(samples / size));
  for (let frame = 0; frame < levels.length; frame++) {
    let sum = 0;
    for (let i = 0; i < size; i++) {
      const sample = wav.readInt16LE(44 + (frame * size + i) * 2) / 32768;
      sum += sample * sample;
    }
    const rms = Math.sqrt(sum / size);
    levels[frame] = rms > 0 ? Math.max(FLOOR_DB, 20 * Math.log10(rms)) : FLOOR_DB;
  }
  return { step: size / rate, levels };
}

/** Speakers whose words' loudest moments sit well under the loudest voice that talks a fair share. */
export function quietSpeakers(words, wav) {
  const { step, levels } = frameLevels(wav);
  const peaks = new Map();
  for (const word of words) {
    if (!word.speaker) continue;
    const from = Math.max(0, Math.floor(word.start / step));
    const to = Math.min(levels.length, Math.max(from + 1, Math.ceil(word.end / step)));
    if (from >= to) continue;
    let peak = -Infinity;
    for (let frame = from; frame < to; frame++) peak = Math.max(peak, levels[frame]);
    if (!peaks.has(word.speaker)) peaks.set(word.speaker, []);
    peaks.get(word.speaker).push(peak);
  }
  const voices = [...peaks].map(([speaker, list]) => {
    list.sort((a, b) => a - b);
    return { speaker, level: list[Math.floor(list.length / 2)], words: list.length };
  });
  const most = Math.max(0, ...voices.map((voice) => voice.words));
  const loudest = Math.max(-Infinity, ...voices.filter((voice) => voice.words >= most * MIN_SHARE).map((voice) => voice.level));
  return voices.filter((voice) => voice.level < loudest - QUIET_DB).map((voice) => voice.speaker);
}
