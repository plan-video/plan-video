/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// VOD Studio's agent tools, the same for the dashboard Assistant (a tab's sign-in) and agents at /mcp (a
// connector's token, through the agent_* functions): only the backend differs. A part goes out as the New post
// page sends it: its thumbnail first, then queue_vod_part, and its stream heard once it's counted.

import { DapiError, type ToolArgs, type ToolResult } from "@plan.video/dapi";

import { isDateKey } from "@/components/calendar/utils";
import { inEnglish } from "@/lib/i18n";
import { clock, scheduleProblem } from "@/lib/post-rules";
import { momentOf } from "@/lib/time-zone";
import { factsOfBroadcast, fillTemplate, FIND_GAMES, LONGEST_PART, secondsOf, UNVERIFIED_LONGEST, WORTH_HEARING_ON, YOUTUBE_VERIFY_URL, youtubeTitle, type LongUploads, type TitleFacts } from "@/lib/vod-rules";

import type { HeardWord, QueuedPost, SaidAt, StreamFacts, TwitchBroadcast, VodChannel, VodMoment, VodPart, VodPrivacy, VodSettings, VodStream } from "@/lib/vod-studio";

/** A channel as the tools need it. */
export type VodStudioChannel = Pick<VodChannel, "id" | "twitch_login" | "twitch_name" | "automatic"> & {
  settings: Pick<VodSettings, "account" | "title" | "description" | "privacy">;
};

/** Everything VOD Studio keeps for the person in this workspace. */
export type VodStudio = {
  timeZone: string;
  /** The workspace's YouTube accounts; `ready` once a login is stored. */
  youtube: { id: string; handle: string; ready: boolean }[];
  channels: VodStudioChannel[];
  parts: VodPart[];
  streams: VodStream[];
  moments: VodMoment[];
  allowance: number;
  /** The streams counted this month, or on Free (`ever`) every one, as Free sends one stream to try. */
  counted: string[];
  ever: boolean;
};

/** What a part is about to be sent as, for the person's yes. */
export type VodSend = { post: QueuedPost; youtube: string; stretch: string; stream: string };

export interface VodBackend {
  studio(): Promise<VodStudio>;
  broadcasts(login: string): Promise<TwitchBroadcast[]>;
  hear(channel: string, vod: string, stream: StreamFacts, seconds: number): Promise<void>;
  ask(stream: string, question: string): Promise<VodMoment[]>;
  /** Where words are said in a heard stream (vod_streams id), and every word said in a stretch of it. */
  findWords(stream: string, find: string): Promise<{ matches: SaidAt[]; more: boolean }>;
  wordsIn(stream: string, from: number, to: number): Promise<HeardWord[]>;
  savePart(channel: string, vod: string, stream: StreamFacts, part: { id?: string; start: number; end: number; label: string }): Promise<string>;
  /** Puts a picture of the media library where the part's upload finds it, as its thumbnail. */
  thumbnail(part: VodPart, media: string): Promise<void>;
  queuePart(part: string, post: QueuedPost): Promise<void>;
  /** Whether a YouTube account may post videos over 15 minutes. */
  longUploads(account: string): Promise<LongUploads>;
  /** The Assistant's yes in the tab; agents at /mcp are asked by their own app. False stops the send. */
  confirm?(send: VodSend): Promise<boolean>;
  /** What {title}, {game}, {date}, {part} and {channel} become for a part. */
  facts(part: VodPart, channel: VodStudioChannel, parts: readonly VodPart[]): TitleFacts;
  now(): number;
  /** Where plan.video is, for links to VOD Studio. */
  site: string;
}

/** The broadcast on Twitch from `at` seconds in. */
export function twitchAt(vod: string, at: number): string {
  const s = Math.max(0, Math.floor(at));
  return `https://www.twitch.tv/videos/${vod}?t=${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60)}m${s % 60}s`;
}

/** As VOD Studio's page guesses: seconds to hear a second of stream, then to pick the moments. */
const HEARING_PACE = 25 / 600;
const FINDING_SECONDS = 90;
const SENDABLE: readonly VodPart["state"][] = ["suggested", "dismissed", "failed"];
const DEFAULTS = { title: "{title} | {part}", description: "", privacy: "public" as VodPrivacy };

/** h:mm:ss, always with the hours, so an agent can't read 12:03 as a time of day. */
export function hms(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 3600)}:${String(Math.floor((whole % 3600) / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

/** Whole seconds, for a part: `round` is Math.floor for a start and Math.ceil for an end, so a word's time keeps the word whole. */
function secondsIn(value: string | number | undefined, name: string, round: (seconds: number) => number = Math.round): number | undefined {
  if (value === undefined) return undefined;
  const seconds = typeof value === "number" ? value : secondsOf(value);
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) throw new DapiError("invalid-input", `${name} is h:mm:ss or seconds, such as 1:02:03 or 3723.`);
  return round(seconds);
}

/** The most seconds of words read at once. */
const WORDS_SPAN = 600;

const loginOf = (text: string) => text.trim().toLowerCase().replace(/^@/, "").replace(/^https?:\/\/(www\.)?twitch\.tv\//, "").split(/[/?#]/)[0]!;

const partView = (part: Pick<VodPart, "id" | "vod" | "start_s" | "end_s" | "label" | "state" | "error">) => ({
  id: part.id,
  stream: part.vod,
  start: hms(part.start_s),
  end: hms(part.end_s),
  label: part.label,
  state: part.state,
  ...(part.state === "failed" && part.error ? { error: part.error } : {}),
});

const momentView = (vod: string) => (moment: VodMoment) => ({
  id: moment.id,
  watch: twitchAt(vod, moment.start_s),
  start: hms(moment.start_s),
  end: hms(moment.end_s),
  minutes: Math.round((moment.end_s - moment.start_s) / 6) / 10,
  title: moment.title,
  reason: moment.reason,
  asked: moment.asked,
  kind: moment.kind === "game" ? ("game" as const) : ("moment" as const),
  result: moment.kind === "game" ? (moment.result ?? null) : null,
});

const STILL_LIVE = "It's still live, so it's heard as far as it has got. The rest can be heard later, at no extra cost.";
const hearingOf = (row: VodStream | undefined) => (!row ? "not heard" : row.state === "ready" ? "ready" : row.state === "failed" ? "failed" : "listening");

const streamsLeft = (studio: VodStudio, also?: string) =>
  Math.max(0, studio.allowance - studio.counted.length - (also && !studio.counted.includes(also) ? 1 : 0));

function noChannels(studio: VodStudio) {
  if (!studio.channels.length) throw new DapiError("not-found", "No Twitch channel is set up in VOD Studio yet. Ask the user to add one in plan.video's VOD Studio.");
}

/** The channel a stream is on and what's known of it: from what's saved, or from each channel's latest streams. */
async function locate(backend: VodBackend, studio: VodStudio, vod: string) {
  noChannels(studio);
  const id = vod.trim().replace(/^v/, "");
  if (!/^\d{1,15}$/.test(id)) throw new DapiError("invalid-input", "Pass a stream id from vod_streams, such as 2345678901.");
  const saved = studio.streams.find((row) => row.vod === id) ?? studio.parts.find((part) => part.vod === id);
  const savedChannel = saved && studio.channels.find((channel) => channel.id === saved.channel_id);
  for (const channel of savedChannel ? [savedChannel] : studio.channels) {
    const broadcast = await backend.broadcasts(channel.twitch_login).then(
      (list) => list.find((stream) => stream.id === id),
      () => undefined,
    );
    if (broadcast) return { channel, vod: id, facts: factsOfBroadcast(broadcast), seconds: broadcast.seconds, live: broadcast.live };
    if (savedChannel && saved) {
      const facts = "stream" in saved ? saved.stream : {};
      const seconds = "seconds" in saved && typeof saved.seconds === "number" ? saved.seconds : (facts.seconds ?? 0);
      return { channel, vod: id, facts, seconds, live: false };
    }
  }
  throw new DapiError("not-found", "That stream isn't among the latest streams of the channels in VOD Studio. List them with vod_streams.");
}

export function createVodTools(backend: VodBackend) {
  return {
    async streams(args: ToolArgs<"vod_streams">): Promise<ToolResult<"vod_streams">> {
      const studio = await backend.studio();
      noChannels(studio);
      const login = args.channel ? loginOf(args.channel) : null;
      const channels = login ? studio.channels.filter((channel) => channel.twitch_login === login) : studio.channels;
      if (login && !channels.length) {
        throw new DapiError("not-found", `${login} isn't in VOD Studio. Its channels are ${studio.channels.map((channel) => channel.twitch_login).join(", ")}.`);
      }
      const limit = args.limit ?? 10;
      return {
        timeZone: studio.timeZone,
        streamsLeft: streamsLeft(studio),
        streamsPerMonth: studio.allowance,
        youtube: studio.youtube.map(({ id, handle }) => ({ id, handle })),
        channels: await Promise.all(
          channels.map(async (channel) => {
            let note: string | undefined;
            const broadcasts = await backend.broadcasts(channel.twitch_login).catch((error: Error) => {
              note = `Its streams couldn't be read from Twitch: ${error.message}`;
              return [] as TwitchBroadcast[];
            });
            return {
              id: channel.id,
              twitch: channel.twitch_login,
              name: channel.twitch_name || channel.twitch_login,
              automatic: channel.automatic,
              youtube: channel.settings.account ?? null,
              ...(note ? { note } : {}),
              streams: broadcasts
                .slice(0, limit)
                .map((stream) => ({
                  id: stream.id,
                  title: stream.title,
                  game: stream.game,
                  date: stream.createdAt,
                  length: hms(stream.seconds),
                  live: stream.live,
                  views: typeof stream.views === "number" ? stream.views : null,
                  counted: studio.counted.includes(stream.id),
                  moments: hearingOf(studio.streams.find((row) => row.channel_id === channel.id && row.vod === stream.id)),
                  parts: studio.parts
                    .filter((part) => part.channel_id === channel.id && part.vod === stream.id && part.state !== "dismissed")
                    .sort((a, b) => a.start_s - b.start_s)
                    .map(partView),
                })),
            };
          }),
        ),
      };
    },

    async moments(args: ToolArgs<"vod_moments">): Promise<ToolResult<"vod_moments">> {
      const studio = await backend.studio();
      const { channel, vod, facts, seconds, live } = await locate(backend, studio, args.stream);
      const stream = {
        id: vod,
        title: facts.title ?? "",
        channel: channel.twitch_login,
        length: hms(seconds),
        open: `${backend.site}/dashboard?${new URLSearchParams({ dashboard: "vods", channel: channel.id, stream: vod })}`,
      };
      const row = studio.streams.find((found) => found.channel_id === channel.id && found.vod === vod);
      const question = args.ask?.replace(/\s+/g, " ").trim() ?? "";
      const askLater = question ? " Then ask again." : "";

      if (!row || row.state === "failed") {
        const cost = studio.counted.includes(vod)
          ? "It's already counted, so it costs nothing more."
          : studio.ever
            ? "It uses Free's one stream to try."
            : `It uses one of this month's streams: ${streamsLeft(studio)} of ${studio.allowance} are left.`;
        if (!args.listen) {
          const said = row ? `Hearing it failed${row.error ? `: ${row.error}` : ""}. Pass listen true to try again.` : "It hasn't been heard yet. Pass listen true to hear it.";
          return { stream, status: hearingOf(row), talkStarts: null, moments: [], note: `${said} ${cost}${live ? ` ${STILL_LIVE}` : ""}` };
        }
        if (!seconds) throw new DapiError("not-found", "Twitch didn't say how long that stream is, so it can't be heard. Try again in a minute.");
        await backend.hear(channel.id, vod, facts, seconds);
        const minutes = Math.max(1, Math.round((seconds * HEARING_PACE + FINDING_SECONDS) / 60));
        return {
          stream,
          status: "listening",
          heard: `0:00:00 of ${hms(seconds)}`,
          talkStarts: null,
          moments: [],
          note: `Hearing it takes about ${minutes} minutes. Call vod_moments again then.${askLater} ${studio.counted.includes(vod) ? "It was already counted." : studio.ever ? "That used Free's one stream to try." : `That used one of this month's streams: ${streamsLeft(studio, vod)} are left.`}${live ? ` ${STILL_LIVE}` : ""}`,
        };
      }

      const found = studio.moments.filter((moment) => moment.stream_id === row.id && !moment.dismissed && (FIND_GAMES || moment.kind !== "game"));
      const views = (moments: VodMoment[]) => [...moments].sort((a, b) => a.start_s - b.start_s).map(momentView(vod));
      const talkStarts = row.starts_s === null ? null : hms(row.starts_s);
      if (row.state !== "ready") {
        const left = row.state === "finding" ? FINDING_SECONDS : (row.seconds - row.heard_s) * HEARING_PACE + FINDING_SECONDS;
        return {
          stream,
          status: "listening",
          heard: `${hms(row.heard_s)} of ${hms(row.seconds)}`,
          talkStarts,
          moments: views(found),
          note: `About ${Math.max(1, Math.round(left / 60))} minutes left. Call vod_moments again then.${askLater}`,
        };
      }

      const goesOn = seconds - row.seconds >= WORTH_HEARING_ON;
      // Refused when it was heard a moment ago: what's found so far still comes back, with why.
      const refused = goesOn && args.listen ? await backend.hear(channel.id, vod, facts, seconds).then(() => "", (error) => (error instanceof Error ? error.message : String(error))) : "";
      if (goesOn && args.listen && !refused) {
        const minutes = Math.max(1, Math.round(((seconds - row.seconds) * HEARING_PACE + FINDING_SECONDS) / 60));
        return {
          stream,
          status: "listening",
          heard: `${hms(row.seconds)} of ${hms(seconds)}`,
          talkStarts,
          moments: views(found),
          note: `Hearing the rest takes about ${minutes} minutes and costs nothing more. Call vod_moments again then, without listen.${askLater}`,
        };
      }

      const asked = question ? await backend.ask(row.id, question) : [];
      const kept = new Map(found.map((moment) => [moment.id, moment]));
      const notes = [
        question && !asked.length && "Nothing like that came up in this stream.",
        row.error && `The rest of the stream couldn't be heard: ${row.error}`,
        goesOn && `It's heard up to ${hms(row.seconds)} of ${hms(seconds)}${live ? " so far" : ""}. ${refused || "Pass listen true to hear the rest, which costs nothing more."}`,
      ].filter(Boolean);
      for (const moment of asked) kept.set(moment.id, moment);
      return {
        stream,
        status: "ready",
        talkStarts,
        moments: views([...kept.values()]),
        ...(notes.length ? { note: notes.join(" ") } : {}),
      };
    },

    async words(args: ToolArgs<"vod_words">): Promise<ToolResult<"vod_words">> {
      const studio = await backend.studio();
      const { channel, vod } = await locate(backend, studio, args.stream);
      const row = studio.streams.find((found) => found.channel_id === channel.id && found.vod === vod);
      const find = args.find?.replace(/\s+/g, " ").trim() ?? "";
      const from = secondsIn(args.from, "from", (seconds) => seconds);
      const to = secondsIn(args.to, "to", (seconds) => seconds);
      if (!find && (from === undefined || to === undefined)) throw new DapiError("invalid-input", "Pass find, or from and to.");
      if (!find && to! <= from!) throw new DapiError("invalid-input", "to has to come after from.");
      if (!find && to! - from! > WORDS_SPAN) throw new DapiError("invalid-input", "Read up to 10 minutes of words at a time.");
      if (!row || row.state !== "ready") {
        const note = !row
          ? "It hasn't been heard yet, so its words aren't known. Hear it with vod_moments and listen true."
          : row.state === "failed"
            ? "Hearing it failed. vod_moments with listen true tries again."
            : "It's still being heard. Call vod_moments to see how it's going, then try again.";
        return { stream: vod, status: hearingOf(row), note };
      }
      if (find) {
        const found = await backend.findWords(row.id, find);
        return {
          stream: vod,
          status: "ready",
          matches: found.matches.map((match) => ({ at: hms(match.start), start: match.start, end: match.end, before: match.before, said: match.said, after: match.after, watch: twitchAt(vod, match.start) })),
          more: found.more,
          ...(found.matches.length ? {} : { note: "Nobody says that in this stream. Try fewer or other words." }),
        };
      }
      return { stream: vod, status: "ready", words: await backend.wordsIn(row.id, from!, to!) };
    },

    async savePart(args: ToolArgs<"save_vod_part">): Promise<ToolResult<"save_vod_part">> {
      const studio = await backend.studio();
      const { channel, vod, facts, seconds, live } = await locate(backend, studio, args.stream);
      const moment = args.moment ? studio.moments.find((found) => found.id === args.moment) : undefined;
      if (args.moment && (!moment || !studio.streams.some((row) => row.id === moment.stream_id && row.vod === vod))) {
        throw new DapiError("not-found", "That moment isn't in this stream. List its moments with vod_moments.");
      }
      const existing = args.part ? studio.parts.find((part) => part.id === args.part) : undefined;
      if (args.part) {
        if (!existing || existing.vod !== vod || existing.channel_id !== channel.id) throw new DapiError("not-found", "That part isn't in this stream. List its parts with vod_streams.");
        if (!SENDABLE.includes(existing.state)) throw new DapiError("invalid-input", "That part is already on its way, so it can't be moved.");
      }
      const start = secondsIn(args.start, "start", Math.floor) ?? moment?.start_s ?? existing?.start_s;
      const end = secondsIn(args.end, "end", Math.ceil) ?? moment?.end_s ?? existing?.end_s;
      if (start === undefined || end === undefined) throw new DapiError("invalid-input", "Pass a moment, or a start and an end.");
      if (end <= start) throw new DapiError("invalid-input", "The end has to come after the start.");
      if (seconds && end > Math.round(seconds)) throw new DapiError("invalid-input", live ? `The stream is live and ${hms(seconds)} in so far, so a part ends by then.` : `The stream is ${hms(seconds)} long, so a part ends by then.`);
      if (end - start > LONGEST_PART) throw new DapiError("invalid-input", "YouTube takes videos up to 12 hours long. Make it shorter, or two parts.");
      const label = (args.label ?? moment?.title ?? existing?.label ?? "").trim().slice(0, 100);
      const id = await backend.savePart(channel.id, vod, facts, { id: existing?.id, start, end, label });
      return { part: partView({ id, vod, start_s: start, end_s: end, label, state: existing?.state === "dismissed" ? "suggested" : (existing?.state ?? "suggested"), error: null }), length: hms(end - start) };
    },

    async publishPart(args: ToolArgs<"publish_vod_part">): Promise<ToolResult<"publish_vod_part">> {
      const studio = await backend.studio();
      noChannels(studio);
      const part = studio.parts.find((found) => found.id === args.part);
      const channel = part && studio.channels.find((found) => found.id === part.channel_id);
      if (!part || !channel) throw new DapiError("not-found", "That part isn't in VOD Studio. List the parts with vod_streams, or make one with save_vod_part.");
      if (!SENDABLE.includes(part.state)) throw new DapiError("invalid-input", "That part is already on its way to YouTube.");

      const settings = { ...DEFAULTS, ...channel.settings };
      const facts = backend.facts(part, channel, studio.parts);
      const title = youtubeTitle(args.title ?? fillTemplate(settings.title, facts));
      if (!title) throw new DapiError("invalid-input", "Give the video a title.");
      const description = (args.description ?? fillTemplate(settings.description, facts)).slice(0, 5000);
      const privacy = args.privacy ?? settings.privacy;

      const ready = studio.youtube.filter((account) => account.ready);
      const named = args.account ?? (settings.account && ready.some((account) => account.id === settings.account) ? settings.account : ready.length === 1 ? ready[0]!.id : undefined);
      const account = named ? studio.youtube.find((found) => found.id === named) : undefined;
      if (!ready.length) throw new DapiError("not-found", "No YouTube channel is connected in this workspace. Ask the user to connect one in plan.video's Connections.");
      if (!account) throw new DapiError("invalid-input", `Pass account, one of: ${ready.map((found) => `${found.id} (${found.handle})`).join(", ")}.`);
      if (!account.ready) throw new DapiError("invalid-input", `${account.handle} needs connecting again in plan.video's Connections before videos can go to it.`);
      let unverified: string | undefined;
      if (part.end_s - part.start_s > UNVERIFIED_LONGEST) {
        const long = await backend.longUploads(account.id).catch((): LongUploads => "unknown");
        // YouTube can say "eligible" for a while after the channel is verified, so it's a warning, not a refusal.
        if (long === "eligible") {
          unverified = `YouTube says ${account.handle} isn't verified for videos over 15 minutes, which it sometimes still says after verifying. If it really isn't, YouTube turns the video down: ask the user to check Feature eligibility in YouTube Studio, or verify at ${YOUTUBE_VERIFY_URL}.`;
        }
        if (long === "disallowed") throw new DapiError("unsupported", `YouTube doesn't let ${account.handle} post videos over 15 minutes. Make the part 15 minutes or shorter.`);
      }

      if ((args.day === undefined) !== (args.time === undefined)) throw new DapiError("invalid-input", "Pass a day and a time together, or neither to send it once it's cut.");
      let at: QueuedPost["at"] = null;
      if (args.day !== undefined && args.time !== undefined) {
        if (!isDateKey(args.day)) throw new DapiError("invalid-input", "Day is YYYY-MM-DD.");
        const time = clock(args.time);
        const problem = inEnglish(() => scheduleProblem(momentOf(args.day!, time, studio.timeZone), studio.timeZone, backend.now()));
        if (problem) throw new DapiError("invalid-input", problem);
        at = { day: args.day, start: time, timeZone: studio.timeZone };
      }

      // A thumbnail template is filled in for each video as it's published in VOD Studio, which an agent doesn't do.
      const asked = args.thumbnail?.trim();
      let media: string | null = null;
      if (asked?.startsWith("media:") && asked.length > 6) media = asked.slice(6);
      else if (asked && asked !== "youtube") throw new DapiError("invalid-input", "Pass thumbnail as a media id from list_media, such as media:2f9c1e, or youtube.");
      if (!studio.counted.includes(part.vod) && studio.counted.length >= studio.allowance) {
        throw new DapiError("unsupported", studio.ever ? "Free's one stream to try is sent. Paid plans send more each month." : `This month's ${studio.allowance} streams are sent. More come with a bigger plan, or next month.`);
      }

      const post: QueuedPost = { title, description, privacy, madeForKids: args.madeForKids ?? false, tags: args.tags ?? [], account: account.id, thumbnail: false, at };
      const stretch = `${hms(part.start_s)}–${hms(part.end_s)}`;
      if (backend.confirm && !(await backend.confirm({ post, youtube: account.handle, stretch, stream: part.stream.title ?? "" }))) {
        throw new DapiError("canceled", "The person didn't confirm in plan.video, so nothing was sent. Ask them before trying again.");
      }

      if (media) await backend.thumbnail(part, media);
      const thumbnail = media ? "picture" : "youtube";

      await backend.queuePart(part.id, { ...post, thumbnail: !!media });
      return {
        part: part.id,
        post: `vod${part.id.replace(/-/g, "")}`,
        title,
        youtube: account.handle,
        privacy,
        when: at ? `${at.day} ${at.start} (${at.timeZone})` : "As soon as it's cut from the stream.",
        thumbnail,
        streamsLeft: streamsLeft(studio, part.vod),
        ...(unverified ? { note: unverified } : {}),
      };
    },
  };
}
