/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Clip Studio. Not in the catalog: the Assistant runs these in the tab, and services/mcp runs find_clips itself.

import { z } from "zod";
import { defineTool } from "../tool";

const Stream = z.object({
  id: z.string().describe("The broadcast's id in Clip Studio."),
  title: z.string(),
  channel: z.string(),
  source: z.enum(["twitch", "kick", "youtube"]).optional().describe("Left out for clips the user uploaded."),
  seconds: z.int().describe("How long the broadcast is."),
  game: z.string().describe("What was streamed, where the platform says."),
});

const Clip = z.object({
  id: z.string().optional().describe("The clip's id, for export_clip. Only clips saved in Clip Studio in this browser have one."),
  title: z.string().describe("A short hook, also shown over the clip's first seconds."),
  at: z.string().describe("Where it starts in the broadcast, as H:MM:SS."),
  seconds: z.number().describe("The clip's length."),
  virality: z.int().optional().describe("0 to 100: how likely it is to do well as a short, from what was said, chat and viewers' own clips."),
  caption: z.string().describe("A suggested post caption."),
  reason: z.string().optional().describe("Why it was picked."),
});

export const findClips = defineTool({
  name: "find_clips",
  title: "Find clips in a stream",
  description:
    "Find the moments in a past Twitch, Kick or YouTube broadcast worth a short vertical clip, with plan.video's Clip Studio, from the broadcast's link or a channel's link (for its latest broadcast). It listens to the stream, reads its chat and viewers' clips, and picks up to 10 moments, best first, each with a hook title, captions and a suggested post caption. A long stream takes a few minutes. Each new stream counts once against the user's Clip Studio streams for the month (1 in all on Free); finding clips in the same stream again is free and returns what was found. The clips are saved to Clip Studio, where the user can change their layout, captions and length. When status is running, it's still at work: call find_clips again with the same link to wait for it.",
  input: z.object({
    link: z.string().min(1).max(500).describe("A link to a past broadcast (a Twitch VOD, a Kick video or a YouTube video or live), or a channel's link for its latest broadcast."),
  }),
  output: z.object({
    status: z.enum(["done", "running"]),
    step: z.string().optional().describe("What it's doing while running."),
    stream: Stream.optional(),
    clips: z.array(Clip).describe("Best first. Empty while running."),
    note: z.string().optional().describe("Something the user should know, such as a caption allowance that ran out partway."),
  }),
});

export const listClips = defineTool({
  name: "list_clips",
  title: "Clip Studio clips",
  description:
    "List the streams in the user's Clip Studio, newest first, with the clips found or made in each. Use it to find a clip they mean (\"the best one from yesterday's stream\") without finding clips again.",
  input: z.object({
    search: z.string().max(200).optional().describe("Words the stream's title or channel contains."),
    limit: z.int().min(1).max(20).optional().describe("How many streams to return (default 5)."),
  }),
  output: z.object({
    streams: z.array(
      Stream.extend({
        found: z.string().describe("When the clips were found, as an ISO time."),
        clips: z.array(
          Clip.extend({
            posted: z.boolean().describe("Whether it was already sent to New post or downloaded."),
          }),
        ),
      }),
    ),
  }),
});

export const exportClip = defineTool({
  name: "export_clip",
  title: "Make a clip's video",
  description:
    "Render a Clip Studio clip as a vertical 1080×1920 video, with its layout, captions and hook as set in Clip Studio, and add it to the user's media library. Returns its media id to pass to schedule_post as media, with the clip's caption or your own. Takes about a minute.",
  input: z.object({
    clip: z.string().min(1).max(100).describe("The clip's id, from find_clips or list_clips."),
  }),
  output: z.object({
    media: z.string().describe("The video's media id, such as media:2f9c1e."),
    name: z.string(),
    seconds: z.number(),
    caption: z.string().describe("The clip's suggested post caption."),
  }),
});
