/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What's been read of a stream for its timeline and search: its sound as bars, and every word said once someone
// looks for one. Kept on this device apart from the stream's clips, which are saved on every edit and would drag it along.

import { openDB, type IDBPDatabase } from "idb";
import { createSignal, type Accessor } from "solid-js";

import { mergeHeard } from "@/lib/clip-studio";
import { learnedCaptionWords } from "@/lib/caption-words";
import { inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { BARS_A_SECOND } from "@/lib/stream-timeline";
import { ClipsRefused, readLines, refusal, token, type ChatPace, type Heard, type HeardWord, type StreamVideo } from "@/lib/stream-clips";

/**
 * `bytes` holds BARS_A_SECOND bars a second, and grows as the sound is read; `done` once all of it has been, and `muted` known then:
 * the stretches Twitch silenced. `of` is how long the stream was when it was read, which a live one outgrows.
 */
export type StreamSound = { bytes: Uint8Array; done: boolean; of?: number; muted?: [number, number][] };
/** Hearing a stream through: `heard` of `of` seconds have words. */
export type Hearing = { heard: number; of: number };

export type StreamTrack = {
  sound: Accessor<StreamSound | null>;
  /** The sound couldn't be read; readSound tries again. */
  soundFailed: Accessor<boolean>;
  /** Reads the sound of a stream `seconds` long, unless that much of it has been read. */
  readSound(seconds: number): void;
  chat: Accessor<ChatPace | undefined>;
  /** Words heard for search, on top of what the scan heard. */
  words: Accessor<Heard | null>;
  hearing: Accessor<Hearing | null>;
  /** Why the last hearing stopped short, "" when it didn't. */
  hearFailed: Accessor<string>;
  /** Hears everything `known` and `words` don't cover of a stream `seconds` long, unless that much of it has been heard through. */
  hearRest(known: Heard, seconds: number): void;
};

/** `through`: how long the stream was when it was last heard to its end. Its silenced parts never join `words.spans`, so those can't tell. */
type Saved = { id: string; bytes?: Uint8Array; of?: number; muted?: [number, number][]; chat?: ChatPace; words?: Heard; through?: number };
type TrackDB = IDBPDatabase<{ tracks: { key: string; value: Saved } }>;
const databases = new Map<string, Promise<TrackDB>>();

function database(userId: string): Promise<TrackDB> {
  let open = databases.get(userId);
  if (!open) {
    open = openDB(`plan-video-stream-tracks.${userId}`, 1, {
      upgrade(db) {
        db.createObjectStore("tracks", { keyPath: "id" });
      },
    }) as Promise<TrackDB>;
    databases.set(userId, open);
  }
  return open;
}

/** Drops what was read of streams no longer in Clip Studio. */
export async function forgetUnusedTracks(userId: string | undefined, vods: Iterable<string>): Promise<void> {
  if (!userId) return;
  const used = new Set(vods);
  const db = await database(userId);
  for (const id of await db.getAllKeys("tracks")) if (!used.has(String(id))) await db.delete("tracks", id);
}

const tracks = new Map<string, StreamTrack>();
const SAVE_WORDS_MS = 10_000;
const BARS_ROOM = 4096;
/** Sound saved without `of` can end this many seconds before its stream does and still be all of it. */
const SHORT_OF = 60;

/** The stream's track, one for the page's life: what's being read carries on while another stream is looked at. */
export function streamTrack(userId: string | undefined, video: StreamVideo): StreamTrack {
  const key = `${userId ?? ""}:${video.id}`;
  let track = tracks.get(key);
  if (!track) tracks.set(key, (track = createTrack(userId, video)));
  return track;
}

function createTrack(userId: string | undefined, video: StreamVideo): StreamTrack {
  const [sound, setSound] = createSignal<StreamSound | null>(null);
  const [soundFailed, setSoundFailed] = createSignal(false);
  const [chat, setChat] = createSignal<ChatPace | undefined>();
  const [words, setWords] = createSignal<Heard | null>(null);
  const [hearing, setHearing] = createSignal<Hearing | null>(null);
  const [hearFailed, setHearFailed] = createSignal("");
  let through = 0;

  const save = async () => {
    if (!userId) return;
    const read = sound();
    const row: Saved = { id: video.id, ...(read?.done ? { bytes: read.bytes, of: read.of, muted: read.muted } : {}), ...(chat() ? { chat: chat() } : {}), ...(words() ? { words: words()! } : {}), ...(through ? { through } : {}) };
    await (await database(userId)).put("tracks", row);
  };
  const loaded = (async () => {
    if (!userId) return;
    const row = await (await database(userId)).get("tracks", video.id);
    if (row?.bytes && row.muted) setSound({ bytes: row.bytes, done: true, of: row.of ?? row.bytes.length / 2 / BARS_A_SECOND + SHORT_OF, muted: row.muted });
    if (row?.chat) setChat(row.chat);
    if (row?.words) setWords(row.words);
    through = row?.through ?? 0;
  })().catch(() => {});

  let reading = false;
  let wanted = 0;
  const hasSound = () => !!sound()?.done && (sound()!.of ?? 0) >= wanted;
  const readSound = async (seconds: number) => {
    wanted = Math.max(wanted, seconds);
    if (reading || inGuestMode()) return;
    reading = true;
    try {
      await loaded;
      // The stream can turn out longer while it's being read.
      while (!hasSound()) await readWhole(wanted);
    } catch {
      setSoundFailed(true);
    } finally {
      reading = false;
    }
  };
  const readWhole = async (of: number) => {
    setSoundFailed(false);
    const response = await fetch(`/api/clips/sound?${new URLSearchParams({ vod: video.id, seconds: String(Math.ceil(of)) })}`, { headers: { Authorization: `Bearer ${await token()}` } });
    if (!response.ok || !response.body) throw await refusal(response);
    let bytes = new Uint8Array(Math.ceil(of) * BARS_A_SECOND * 2 + BARS_ROOM);
    let size = 0;
    let finished = false;
    let muted: [number, number][] = [];
    await readLines<{ type: "bars"; at: number; bars: string } | { type: "done"; muted?: [number, number][]; chat?: ChatPace }>(response.body, (line) => {
      if (line.type === "done") {
        finished = true;
        muted = line.muted ?? [];
        if (line.chat) setChat(line.chat);
        return;
      }
      const part = Uint8Array.from(atob(line.bars), (letter) => letter.charCodeAt(0));
      if (line.at * 2 + part.length > bytes.length) {
        const wider = new Uint8Array(line.at * 2 + part.length + BARS_ROOM);
        wider.set(bytes);
        bytes = wider;
      }
      bytes.set(part, line.at * 2);
      size = Math.max(size, line.at * 2 + part.length);
      // What was read of it before stays until there's more.
      if (size > (sound()?.bytes.length ?? 0)) setSound({ bytes: bytes.subarray(0, size), done: false });
    });
    if (!finished) throw new Error("The sound stopped short.");
    setSound({ bytes: bytes.slice(0, size), done: true, of, muted });
    await save().catch(() => {});
  };

  const hearRest = async (known: Heard, seconds: number) => {
    await loaded;
    if (hearing() || inGuestMode() || through >= seconds) return;
    setHearFailed("");
    setHearing({ heard: 0, of: seconds });
    try {
      const captionWords = learnedCaptionWords();
      const spans = mergeHeard({ words: [], spans: known.spans }, { words: [], spans: words()?.spans ?? [] }).spans;
      const response = await fetch("/api/clips/words", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ vod: video.id, spans, ...(captionWords.length ? { captionWords } : {}) }),
      }).catch(() => null);
      if (!response) throw new ClipsRefused(t("Couldn't reach plan.video. Try again in a moment."));
      if (!response.ok || !response.body) throw await refusal(response);
      let missed: number | null = null;
      let savedAt = Date.now();
      await readLines<{ type: "start"; heard: number; of: number } | { type: "words"; span: [number, number]; words: HeardWord[] } | { type: "done"; missed: number }>(response.body, (line) => {
        if (line.type === "start") setHearing({ heard: line.heard, of: line.of });
        else if (line.type === "done") missed = line.missed;
        else {
          setWords((before) => mergeHeard(before ?? { words: [], spans: [] }, { words: line.words, spans: [line.span] }));
          setHearing((now) => now && { ...now, heard: Math.min(now.of, now.heard + line.span[1] - line.span[0]) });
          if (Date.now() - savedAt > SAVE_WORDS_MS) {
            savedAt = Date.now();
            void save().catch(() => {});
          }
        }
      });
      if (missed === 0) through = seconds;
      else setHearFailed(t("Some of the stream couldn't be listened to."));
    } catch (error) {
      setHearFailed(error instanceof ClipsRefused ? error.message : t("Couldn't reach plan.video. Try again in a moment."));
    } finally {
      await save().catch(() => {});
      setHearing(null);
    }
  };

  return { sound, soundFailed, readSound: (seconds) => void readSound(seconds), chat, words, hearing, hearFailed, hearRest: (known, seconds) => void hearRest(known, seconds) };
}
