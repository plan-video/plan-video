/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// VOD Studio: a Twitch channel's past streams, whole or in parts, sent to a YouTube channel.

import { z } from "zod";
import { defineTool } from "../tool";

const Clock = z.union([z.string(), z.number()]);

const PartState = z
  .enum(["suggested", "dismissed", "waiting", "cutting", "done", "failed"])
  .describe("suggested: ready to publish, waiting in VOD Studio. waiting and cutting: on its way, being cut from the stream. done: a post on the calendar. failed: couldn't be cut, and can be published again. dismissed: hidden there.");

const Part = z.object({
  id: z.string(),
  stream: z.string().describe("The Twitch stream it's cut from."),
  start: z.string().describe("Where it starts in the stream, h:mm:ss."),
  end: z.string().describe("Where it ends, h:mm:ss."),
  label: z.string(),
  state: PartState,
  error: z.string().optional().describe("Why it couldn't be cut, when it failed."),
});

const Moment = z.object({
  id: z.string().describe("Pass as moment to save_vod_part."),
  watch: z.string().describe("The moment on Twitch, from its start, while Twitch keeps the stream (7 to 60 days). Give it as a link so they can watch it."),
  start: z.string().describe("h:mm:ss in the stream."),
  end: z.string(),
  minutes: z.number(),
  title: z.string().describe("A title for YouTube."),
  reason: z.string().describe("Why it's worth a video."),
  asked: z.string().nullable().describe("What was asked for, or null for a moment found when the stream was heard."),
  kind: z.enum(["moment", "game"]).describe("game: one whole match, found by VOD Studio's Games tab."),
  result: z.enum(["won", "lost"]).nullable().describe("For a game, won or lost when the stream showed it."),
});

const Hearing = z
  .enum(["not heard", "listening", "ready", "failed"])
  .describe("not heard: its moments haven't been looked for. listening: being heard now. ready: its moments are found. failed: hearing it failed, and listen true tries again.");

export const vodStreams = defineTool({
  name: "vod_streams",
  title: "VOD Studio streams",
  description:
    "List the Twitch channels set up in plan.video's VOD Studio, their latest streams, and the parts made from each. VOD Studio sends a stream to YouTube, whole or in parts, also while it's still live: as far as it has got. Call this first, and use the stream ids it returns. It also says how many streams are left this month: each stream counts once, whether it's heard for its moments or any part of it is published.",
  input: z.object({
    channel: z.string().optional().describe("Only this Twitch channel, by login. Omit for every channel."),
    limit: z.int().min(1).max(30).optional().describe("How many of each channel's latest streams (default 10)."),
  }),
  output: z.object({
    timeZone: z.string().describe("The dashboard time zone, that days and times are read in."),
    streamsLeft: z.int().describe("Streams left this month, or on Free the one stream to try."),
    streamsPerMonth: z.int(),
    youtube: z.array(z.object({ id: z.string(), handle: z.string() })).describe("The YouTube channels connected in this workspace, for publish_vod_part's account."),
    channels: z.array(
      z.object({
        id: z.string(),
        twitch: z.string().describe("The Twitch login."),
        name: z.string(),
        automatic: z.boolean().describe("Auto-scan is on: each new stream is split into parts and heard for its moments once it ends, and waits in VOD Studio."),
        youtube: z.string().nullable().describe("The YouTube account id its videos go to by default."),
        note: z.string().optional().describe("Why its streams couldn't be listed."),
        streams: z.array(
          z.object({
            id: z.string().describe("The stream id to pass to vod_moments and save_vod_part."),
            title: z.string(),
            game: z.string(),
            date: z.string().nullable().describe("When it was streamed, as an ISO time."),
            length: z.string().describe("h:mm:ss. For a live stream, how far it has got."),
            live: z.boolean().describe("Still live: parts can be made of it now, up to its length so far. Its moments so far can be found too."),
            views: z.int().nullable(),
            counted: z.boolean().describe("Already counted this month, so hearing it or publishing it costs nothing more."),
            moments: Hearing,
            parts: z.array(Part),
          }),
        ),
      }),
    ),
  }),
});

export const vodMoments = defineTool({
  name: "vod_moments",
  title: "Find moments in a stream",
  description:
    "The moments of a Twitch stream in VOD Studio worth a video of their own: stories, topics, matches, each with its stretch of the stream and a title. A stream has to be heard first: pass listen true to start, which uses one of this month's streams unless it's already counted (vod_streams says). A stream that's still live is heard as far as it has got; once it has gone on, listen true hears the rest at no extra cost, once every 15 minutes at most, keeping the moments found before. Hearing takes a few minutes for every hour of stream; call again to see how it's going. Pass ask to find something in particular once it's heard, such as \"when he talks about the referees\": up to three stretches come back, 20 asks a day for each stream.",
  input: z.object({
    stream: z.string().min(1).describe("A stream id from vod_streams."),
    ask: z.string().max(200).optional().describe("What to find, in a few words."),
    listen: z.boolean().optional().describe("Start hearing the stream when it hasn't been, or the rest of one heard while it was live. Uses one of this month's streams unless it's already counted."),
  }),
  output: z.object({
    stream: z.object({
      id: z.string(),
      title: z.string(),
      channel: z.string(),
      length: z.string(),
      open: z.string().describe("The stream in plan.video's VOD Studio, where its moments play and become parts."),
    }),
    status: Hearing,
    heard: z.string().optional().describe("How much has been heard so far, while listening."),
    talkStarts: z.string().nullable().describe("Where the streamer starts talking, after the waiting screen. A first part usually starts here."),
    moments: z.array(Moment),
    note: z.string().optional(),
  }),
});

export const vodWords = defineTool({
  name: "vod_words",
  title: "Find words in a stream",
  description:
    "Find where words are said in a heard Twitch stream in VOD Studio, or read every word said in a stretch of it, each with its time. Use it to start or end a part on exact words, such as \"from when he says okay chat to see you tomorrow\": pass the first word's start and the last word's end, in seconds, to save_vod_part. A part's video can only begin on a keyframe, so it may start up to 3 seconds before its first word. The stream has to be heard first (vod_moments with listen true). Finding words costs nothing.",
  input: z.object({
    stream: z.string().min(1).describe("A stream id from vod_streams."),
    find: z.string().max(200).optional().describe("Words to find, such as \"see you tomorrow\". Case and punctuation don't matter, and the last word may be unfinished."),
    from: Clock.optional().describe("Instead of find: read every word from here, as h:mm:ss or seconds. Pass with to, up to 10 minutes apart."),
    to: Clock.optional().describe("Where the stretch to read ends."),
  }),
  output: z.object({
    stream: z.string(),
    status: Hearing,
    matches: z
      .array(
        z.object({
          at: z.string().describe("h:mm:ss in the stream."),
          start: z.number().describe("Seconds into the stream the first word starts: a part's start."),
          end: z.number().describe("Seconds into the stream the last word ends: a part's end."),
          before: z.string().describe("A few words said just before."),
          said: z.string(),
          after: z.string().describe("A few words said just after."),
          watch: z.string().describe("The place on Twitch, while Twitch keeps the stream."),
        }),
      )
      .optional()
      .describe("Where the words are said, first to last, up to 20."),
    more: z.boolean().optional().describe("There were more than 20 places: add words to narrow it down."),
    words: z
      .array(z.object({ text: z.string(), start: z.number().describe("Seconds into the stream."), end: z.number() }))
      .optional()
      .describe("Every word said in the stretch."),
    note: z.string().optional(),
  }),
});

export const saveVodPart = defineTool({
  name: "save_vod_part",
  title: "Cut a part",
  description:
    "Make a part of a Twitch stream to publish as its own YouTube video, or move one that hasn't gone out yet. Pass a moment from vod_moments, or a start and end. It works on a stream that's still live, up to where it has got (vod_streams' length). It waits in VOD Studio until publish_vod_part sends it. A part is at most 12 hours long.",
  input: z.object({
    stream: z.string().min(1).describe("A stream id from vod_streams."),
    moment: z.string().optional().describe("A moment id from vod_moments: the part takes its stretch and title."),
    start: Clock.optional().describe("Where it starts, as h:mm:ss or seconds. Seconds may be a word's start from vod_words, rounded down to the second it's said in."),
    end: Clock.optional().describe("Where it ends, as h:mm:ss or seconds. Seconds may be a word's end from vod_words, rounded up so the word is said in full."),
    label: z.string().max(100).optional().describe("What it's about. Fills {game} in the channel's title, and shows in VOD Studio."),
    part: z.string().optional().describe("An existing part's id, to move it instead of making one."),
  }),
  output: z.object({ part: Part, length: z.string() }),
});

export const publishVodPart = defineTool({
  name: "publish_vod_part",
  title: "Publish a part to YouTube",
  description:
    "Send a part from VOD Studio to YouTube. plan.video cuts it from the Twitch stream, then it goes out at the day and time given, or as soon as it's cut when they're left out, and shows on the calendar. Title, description and visibility start from the channel's settings in VOD Studio; pass them to change them for this video. Its stream counts against this month's streams if it isn't already.",
  input: z.object({
    part: z.string().min(1).describe("A part id from vod_streams or save_vod_part."),
    title: z.string().max(100).optional().describe("The YouTube title, up to 100 characters. Defaults to the channel's title in VOD Studio."),
    description: z.string().max(5000).optional().describe("The YouTube description. Defaults to the channel's."),
    privacy: z.enum(["public", "unlisted", "private"]).optional().describe("Who can watch. Defaults to the channel's."),
    account: z.string().optional().describe("A YouTube account id from vod_streams. Defaults to the channel's, or the only one connected."),
    day: z.string().optional().describe("YYYY-MM-DD in the dashboard time zone. Pass with time, or leave both out to send it once it's cut."),
    time: z.string().optional().describe("HH:MM in that time zone, 24-hour."),
    thumbnail: z
      .string()
      .optional()
      .describe("A picture from the media library by media id, such as media:2f9c1e (a JPEG or PNG up to 2 MB). Left out, YouTube picks it."),
    madeForKids: z.boolean().optional().describe("Whether it's made for children, as YouTube asks. Default false."),
    tags: z.array(z.string().max(100)).max(100).optional(),
  }),
  output: z.object({
    part: z.string(),
    post: z.string().describe("The calendar post it becomes once it's cut."),
    title: z.string(),
    youtube: z.string().describe("The YouTube channel it goes to."),
    privacy: z.enum(["public", "unlisted", "private"]),
    when: z.string().describe("When it goes out: a day and time in the dashboard time zone, or once it's cut."),
    thumbnail: z.enum(["picture", "youtube"]),
    streamsLeft: z.int(),
    note: z.string().optional(),
  }),
});
