// Built by scripts/build-posting.mjs from apps/web/src/dapi/server/posts.ts. Don't edit: run `npm run posting`.

// packages/dapi/src/tool.ts
function defineTool(tool) {
  return tool;
}

// packages/dapi/src/tools/posts.ts
import { z } from "zod";
var PlatformId = z.enum(["tiktok", "instagram", "youtube", "x", "facebook", "linkedin", "threads", "bluesky", "pinterest"]);
var PostStatus = z.enum(["draft", "scheduled", "posted"]);
var Repeat = z.object({
  every: z.int().min(1).max(99).optional().describe("How many of unit between posts. Omit for weekday, which is Monday to Friday."),
  unit: z.enum(["day", "week", "month", "weekday"]),
  until: z.string().optional().describe("Last day, YYYY-MM-DD, inclusive."),
  times: z.int().min(1).max(99).optional().describe("Stop after this many posts, including the first.")
});
var YouTubeSettings = z.object({
  title: z.string().optional().describe("YouTube title. Defaults to the first line of the caption."),
  privacy: z.enum(["public", "unlisted", "private"]).optional().describe("Who can watch. Defaults to public."),
  madeForKids: z.boolean().optional().describe("Whether the video is made for kids."),
  tags: z.array(z.string()).optional().describe("Tags, without a leading #. 30 characters each, 500 altogether.")
});
var TikTokPrivacy = z.enum(["public", "friends", "followers", "private"]);
var TikTokSettings = z.object({
  privacy: TikTokPrivacy.optional().describe(
    "Who can watch, as the user picked it from the choices tiktok_creator lists. There is no default: ask. Needed with promotion before a post goes to the TikTok profile."
  ),
  comments: z.boolean().optional().describe("Allow comments. Off unless the user turns it on."),
  duet: z.boolean().optional().describe("Allow Duet, for a video. Off unless the user turns it on."),
  stitch: z.boolean().optional().describe("Allow Stitch, for a video. Off unless the user turns it on."),
  promotion: z.enum(["none", "your_brand", "branded_content", "both"]).optional().describe(
    "Whether the post promotes something, as the user answered: none; your_brand, when it promotes themselves or their own business (labelled Promotional content); branded_content, when it promotes another brand or a third party (labelled Paid partnership, and it can't be private); or both. Required with privacy."
  ),
  inbox: z.boolean().optional().describe("Send the video to the TikTok inbox instead of posting it to the profile. The person finishes it in TikTok.")
});
var InstagramSettings = z.object({
  trialReel: z.enum(["off", "auto", "manual"]).optional().describe(
    "Make a Reel (a post with one video) a trial reel, shown first to people who don't follow the account: auto shares it with followers if it does well, manual leaves that to the user in the Instagram app, off is a normal Reel. Default off."
  )
});
var ThreadReply = z.object({
  text: z.string().min(1).describe("The words. X takes 280 characters, Bluesky 300, and a LinkedIn comment 1,250."),
  delayMinutes: z.int().min(0).max(1440).optional().describe("Minutes after the post, or the follow-up before it, that this one goes out: 0, 1, 5, 15, 30, 60, 180, 360, 720 or 1440. Others are rounded to the nearest. Default 0.")
});
var Thread = z.array(ThreadReply).max(10).describe(
  "Follow-ups posted under the post once it's out, each its delay after the one before: replies under it on X and Bluesky, comments on it on LinkedIn. Other platforms get the post alone. Up to 10."
);
var PostAccount = z.object({
  platform: PlatformId,
  accountId: z.string().describe("Empty when the post names a platform but no account."),
  handle: z.string().describe("Account name. Empty when that account is no longer connected."),
  publishes: z.boolean().describe("True when plan.video can send to this platform.")
});
var PostDelivery = z.object({
  platform: PlatformId,
  state: z.enum(["sending", "sent", "failed"]),
  error: z.string().optional().describe("What the platform said, when the send failed.")
});
var PostApproval = z.object({
  state: z.enum(["pending", "changes", "approved"]).describe("pending: waiting to be approved. changes: sent back with a note. approved: it goes out at its time."),
  by: z.string().optional().describe("Who asked, or who decided."),
  note: z.string().optional().describe("What to change, when changes were asked for.")
}).nullable().describe("Null when nobody asked for approval. A post waiting for approval or sent back is a draft and doesn't go out.");
var ScheduledPost = z.object({
  id: z.string(),
  status: PostStatus,
  approval: PostApproval,
  title: z.string(),
  caption: z.string(),
  day: z.string().describe("YYYY-MM-DD in the dashboard time zone."),
  time: z.string().nullable().describe("HH:MM, or null when a draft has a day and no time."),
  timeZone: z.string(),
  platforms: z.array(PostAccount),
  repeat: z.string().nullable().describe("How it repeats, or null."),
  link: z.string().nullable(),
  thread: z.array(z.object({ text: z.string(), delayMinutes: z.int() })).describe("Follow-ups posted under it once it's out. Empty when it has none."),
  warnings: z.array(z.string()),
  deliveries: z.array(PostDelivery)
});
var postFields = {
  caption: z.string().describe("The caption stored for every platform on the post. One caption: a short platform needs a shorter caption, or leave it off."),
  platforms: z.array(PlatformId).min(1).describe("Where it goes. Ids from social_schema, such as tiktok or x."),
  accounts: z.array(z.string().min(1)).min(1).optional().describe("Connection ids from social_accounts. Required when a platform has more than one account."),
  day: z.string().optional().describe("YYYY-MM-DD in the dashboard time zone, which social_accounts reports."),
  time: z.string().optional().describe("HH:MM in that time zone, 24-hour. 9:00 and 09:00 both work."),
  draft: z.boolean().optional().describe("Save it without scheduling a send. A day and time can still be stored."),
  media: z.union([z.string(), z.array(z.string()).min(1).max(35)]).optional().describe("One video, or up to 35 pictures as a list for a carousel: absolute paths or project library paths. Remote URLs are refused."),
  link: z.string().optional().describe("A destination link stored on the post."),
  youtube: YouTubeSettings.optional(),
  tiktok: TikTokSettings.optional(),
  instagram: InstagramSettings.optional(),
  repeat: Repeat.optional().describe("Repeat from the first day, for as long as the post stays scheduled."),
  thread: Thread.optional()
};
var socialAccounts = defineTool({
  name: "social_accounts",
  title: "Social accounts",
  description: "List the social accounts connected in plan.video. Call this before scheduling and use the returned ids. Tokens are never returned. When a platform has more than one account, schedule_post has to be given an id from here.",
  input: z.object({}),
  output: z.object({
    timeZone: z.string().describe("The dashboard time zone. Day and time arguments are read in this zone."),
    accounts: z.array(z.object({
      id: z.string(),
      platform: PlatformId,
      handle: z.string(),
      publishes: z.boolean().describe("True when plan.video can send to this platform."),
      ready: z.boolean().describe("A login is stored for a platform plan.video sends to, so posts to it can go out. False for a name saved without that login, and for a platform plan.video doesn't send to yet."),
      scheduledRoom: z.number().int().nullable().describe("How many more posts the Free plan can send this month, across all accounts: each account a post goes to counts once. Null when the plan has no limit.")
    }))
  })
});
var socialSchema = defineTool({
  name: "social_schema",
  title: "Platform rules",
  description: "Posting rules for each platform: caption limit, what it accepts, and whether plan.video can publish it. Call this before writing a caption for a short platform such as X or Bluesky. One caption is shared by every platform on a post.",
  input: z.object({
    platform: PlatformId.optional().describe("One platform. Omit for every platform.")
  }),
  output: z.object({
    caption: z.string(),
    platforms: z.array(z.object({
      id: PlatformId,
      name: z.string(),
      captionLimit: z.int(),
      maxVideoSeconds: z.int(),
      maxImages: z.int(),
      hashtagLimit: z.int().nullable(),
      kinds: z.array(z.string()),
      publishes: z.boolean(),
      media: z.enum(["required", "optional"]),
      notes: z.string()
    }))
  })
});
var tiktokCreator = defineTool({
  name: "tiktok_creator",
  title: "TikTok account check",
  description: "Ask TikTok what a connected TikTok account can post right now: the name it posts as, who can watch, whether comments, Duet and Stitch can be on, and the longest video. TikTok requires this before anything goes to a profile, and it can change, so call it each time before you schedule or publish to the TikTok profile. Then tell the user which account the post goes out as, and ask them who can watch (one of privacy; there is no default), whether to allow comments, Duet and Stitch (not those the account has off), and whether the post promotes something. plan.video then shows them TikTok's terms and takes their yes itself before anything goes to the profile. Not needed for tiktok.inbox, where they finish the post in TikTok.",
  input: z.object({
    account: z.string().min(1).optional().describe("A TikTok connection id from social_accounts. Required when there's more than one.")
  }),
  output: z.object({
    accountId: z.string(),
    nickname: z.string().describe("The name the post goes out as. Tell the user."),
    username: z.string(),
    privacy: z.array(TikTokPrivacy).describe("Who this account may show a post to. Offer these and nothing else."),
    comments: z.boolean().describe("False when the account has comments off in TikTok: they stay off."),
    duet: z.boolean().describe("False when the account has Duet off in TikTok: it stays off."),
    stitch: z.boolean().describe("False when the account has Stitch off in TikTok: it stays off."),
    maxVideoSeconds: z.number().describe("The longest video this account can post."),
    consent: z.string().describe("TikTok's terms, which plan.video shows the user before a post goes to the profile."),
    brandedConsent: z.string().describe("Its terms for branded content.")
  })
});
var schedulePost = defineTool({
  name: "schedule_post",
  title: "Schedule post",
  description: "Save a post on the plan.video calendar. A scheduled post goes out on its own at its day and time, from plan.video's servers, even with the app closed, once it has synced to the account, so the app has to stay open until then. A draft stays until the user schedules it. Pass platforms and a caption, then either a future day and time or draft true. Call social_accounts first, and pass account ids when a platform has more than one account. Attach one local video, or pictures for a carousel, with media. A platform whose publishes is false in social_schema is only kept on the calendar.",
  input: z.object(postFields),
  output: ScheduledPost
});
var copyPost = defineTool({
  name: "copy_post",
  title: "Copy post",
  description: "Make a new post from an existing one, posted or not: the same caption, platforms, accounts, video or pictures, link and platform settings, on a new day and time or as a draft. Pass caption, platforms or accounts to change them on the copy. The original stays as it is. This does not publish. Use it to post something again.",
  input: z.object({
    id: z.string().min(1).describe("The post to copy, from list_posts."),
    day: postFields.day,
    time: postFields.time,
    draft: postFields.draft,
    caption: postFields.caption.optional().describe("A new caption for the copy. Omit to keep the original's."),
    platforms: postFields.platforms.optional().describe("Where the copy goes. Omit to keep the original's platforms."),
    accounts: postFields.accounts,
    thread: Thread.optional().describe("Follow-ups for the copy, in place of the original's. Omit to keep the original's, or pass [] for none."),
    tiktok: TikTokSettings.optional().describe(
      "Changes to the copy's TikTok settings."
    ),
    instagram: InstagramSettings.optional().describe("Changes to the copy's Instagram settings.")
  }),
  output: ScheduledPost
});
var listPosts = defineTool({
  name: "list_posts",
  title: "List posts",
  description: "List posts on the calendar, oldest first, or one post when id is set. Includes status, time, accounts, and whether a send succeeded or failed. Does not include tokens.",
  input: z.object({
    id: z.string().optional().describe("One post. Other filters are ignored."),
    status: PostStatus.optional(),
    platform: PlatformId.optional(),
    from: z.string().optional().describe("First day, YYYY-MM-DD, inclusive."),
    to: z.string().optional().describe("Last day, YYYY-MM-DD, inclusive."),
    limit: z.int().min(1).max(100).optional().describe("How many to return (default 50).")
  }),
  output: z.object({
    timeZone: z.string(),
    total: z.int().describe("How many matched before the limit."),
    posts: z.array(ScheduledPost)
  })
});
var updatePost = defineTool({
  name: "update_post",
  title: "Update post",
  description: "Change a draft or a scheduled post. Omitted fields stay as they are. Posted posts stay as they went out. This does not publish. Pass draft true to take a scheduled post back to a draft, or a day and time to schedule a draft.",
  input: z.object({
    id: z.string().min(1),
    ...postFields,
    caption: postFields.caption.optional().describe("The caption stored for every platform on the post. Omit to leave it. One caption: a short platform needs a shorter caption, or leave that platform off."),
    platforms: postFields.platforms.optional().describe("Where it goes. Ids from social_schema, such as tiktok or x. Omit to leave the platforms as they are."),
    repeat: Repeat.nullable().optional().describe("A new repeat, or null to stop repeating."),
    thread: Thread.optional().describe("Follow-ups in place of the post's own. Omit to leave them, or pass [] for none.")
  }),
  output: ScheduledPost
});
var askForApproval = defineTool({
  name: "ask_for_approval",
  title: "Ask for approval",
  description: "Ask for a post to be approved before it goes out, by a client or by the workspace's owner or an admin. It stays on the calendar at its time but off the schedule until it's approved; approving schedules it. Returns the link to send to whoever approves: they approve or ask for changes there without an account, except where members need approval, where anyone with it can only comment and the owner or an admin approves, signed in. Give the user the link. Comes with paid plans.",
  input: z.object({
    id: z.string().min(1).describe("A draft or scheduled post, from list_posts.")
  }),
  output: ScheduledPost.extend({
    approvalLink: z.string().describe("Send this to whoever approves the post.")
  })
});
var deletePost = defineTool({
  name: "delete_post",
  title: "Delete post",
  description: "Delete a draft or a scheduled post from the calendar. Posted posts cannot be deleted, because the platform already has them.",
  input: z.object({
    id: z.string().min(1)
  }),
  output: z.object({
    id: z.string(),
    deleted: z.literal(true)
  })
});
var publishPost = defineTool({
  name: "publish_post",
  title: "Publish post",
  description: "Send a saved post now. Every platform on the post has to be one plan.video sends to, with publishes true in social_schema, which also says what media each needs. This cannot be undone. Do not call it unless the user asked to publish now. plan.video has to stay open until this answers. Call it again to retry a failed send. A post to the TikTok profile goes out only after the user says yes to TikTok's terms in plan.video.",
  input: z.object({
    id: z.string().min(1)
  }),
  output: ScheduledPost
});

// packages/dapi/src/tools/vods.ts
import { z as z2 } from "zod";
var Clock = z2.union([z2.string(), z2.number()]);
var PartState = z2.enum(["suggested", "dismissed", "waiting", "cutting", "done", "failed"]).describe("suggested: ready to publish, waiting in VOD Studio. waiting and cutting: on its way, being cut from the stream. done: a post on the calendar. failed: couldn't be cut, and can be published again. dismissed: hidden there.");
var Part = z2.object({
  id: z2.string(),
  stream: z2.string().describe("The Twitch stream it's cut from."),
  start: z2.string().describe("Where it starts in the stream, h:mm:ss."),
  end: z2.string().describe("Where it ends, h:mm:ss."),
  label: z2.string(),
  state: PartState,
  error: z2.string().optional().describe("Why it couldn't be cut, when it failed.")
});
var Moment = z2.object({
  id: z2.string().describe("Pass as moment to save_vod_part."),
  watch: z2.string().describe("The moment on Twitch, from its start, while Twitch keeps the stream (7 to 60 days). Give it as a link so they can watch it."),
  start: z2.string().describe("h:mm:ss in the stream."),
  end: z2.string(),
  minutes: z2.number(),
  title: z2.string().describe("A title for YouTube."),
  reason: z2.string().describe("Why it's worth a video."),
  asked: z2.string().nullable().describe("What was asked for, or null for a moment found when the stream was heard."),
  kind: z2.enum(["moment", "game"]).describe("game: one whole match, found by VOD Studio's Games tab."),
  result: z2.enum(["won", "lost"]).nullable().describe("For a game, won or lost when the stream showed it.")
});
var Hearing = z2.enum(["not heard", "listening", "ready", "failed"]).describe("not heard: its moments haven't been looked for. listening: being heard now. ready: its moments are found. failed: hearing it failed, and listen true tries again.");
var vodStreams = defineTool({
  name: "vod_streams",
  title: "VOD Studio streams",
  description: "List the Twitch channels set up in plan.video's VOD Studio, their latest streams, and the parts made from each. VOD Studio sends a stream to YouTube, whole or in parts, also while it's still live: as far as it has got. Call this first, and use the stream ids it returns. It also says how many streams are left this month: each stream counts once, whether it's heard for its moments or any part of it is published.",
  input: z2.object({
    channel: z2.string().optional().describe("Only this Twitch channel, by login. Omit for every channel."),
    limit: z2.int().min(1).max(30).optional().describe("How many of each channel's latest streams (default 10).")
  }),
  output: z2.object({
    timeZone: z2.string().describe("The dashboard time zone, that days and times are read in."),
    streamsLeft: z2.int().describe("Streams left this month, or on Free the one stream to try."),
    streamsPerMonth: z2.int(),
    youtube: z2.array(z2.object({ id: z2.string(), handle: z2.string() })).describe("The YouTube channels connected in this workspace, for publish_vod_part's account."),
    channels: z2.array(
      z2.object({
        id: z2.string(),
        twitch: z2.string().describe("The Twitch login."),
        name: z2.string(),
        automatic: z2.boolean().describe("Auto-scan is on: each new stream is split into parts and heard for its moments once it ends, and waits in VOD Studio."),
        youtube: z2.string().nullable().describe("The YouTube account id its videos go to by default."),
        note: z2.string().optional().describe("Why its streams couldn't be listed."),
        streams: z2.array(
          z2.object({
            id: z2.string().describe("The stream id to pass to vod_moments and save_vod_part."),
            title: z2.string(),
            game: z2.string(),
            date: z2.string().nullable().describe("When it was streamed, as an ISO time."),
            length: z2.string().describe("h:mm:ss. For a live stream, how far it has got."),
            live: z2.boolean().describe("Still live: parts can be made of it now, up to its length so far. Its moments so far can be found too."),
            views: z2.int().nullable(),
            counted: z2.boolean().describe("Already counted this month, so hearing it or publishing it costs nothing more."),
            moments: Hearing,
            parts: z2.array(Part)
          })
        )
      })
    )
  })
});
var vodMoments = defineTool({
  name: "vod_moments",
  title: "Find moments in a stream",
  description: `The moments of a Twitch stream in VOD Studio worth a video of their own: stories, topics, matches, each with its stretch of the stream and a title. A stream has to be heard first: pass listen true to start, which uses one of this month's streams unless it's already counted (vod_streams says). A stream that's still live is heard as far as it has got; once it has gone on, listen true hears the rest at no extra cost, once every 15 minutes at most, keeping the moments found before. Hearing takes a few minutes for every hour of stream; call again to see how it's going. Pass ask to find something in particular once it's heard, such as "when he talks about the referees": up to three stretches come back, 20 asks a day for each stream.`,
  input: z2.object({
    stream: z2.string().min(1).describe("A stream id from vod_streams."),
    ask: z2.string().max(200).optional().describe("What to find, in a few words."),
    listen: z2.boolean().optional().describe("Start hearing the stream when it hasn't been, or the rest of one heard while it was live. Uses one of this month's streams unless it's already counted.")
  }),
  output: z2.object({
    stream: z2.object({
      id: z2.string(),
      title: z2.string(),
      channel: z2.string(),
      length: z2.string(),
      open: z2.string().describe("The stream in plan.video's VOD Studio, where its moments play and become parts.")
    }),
    status: Hearing,
    heard: z2.string().optional().describe("How much has been heard so far, while listening."),
    talkStarts: z2.string().nullable().describe("Where the streamer starts talking, after the waiting screen. A first part usually starts here."),
    moments: z2.array(Moment),
    note: z2.string().optional()
  })
});
var vodWords = defineTool({
  name: "vod_words",
  title: "Find words in a stream",
  description: `Find where words are said in a heard Twitch stream in VOD Studio, or read every word said in a stretch of it, each with its time. Use it to start or end a part on exact words, such as "from when he says okay chat to see you tomorrow": pass the first word's start and the last word's end, in seconds, to save_vod_part. A part's video can only begin on a keyframe, so it may start up to 3 seconds before its first word. The stream has to be heard first (vod_moments with listen true). Finding words costs nothing.`,
  input: z2.object({
    stream: z2.string().min(1).describe("A stream id from vod_streams."),
    find: z2.string().max(200).optional().describe(`Words to find, such as "see you tomorrow". Case and punctuation don't matter, and the last word may be unfinished.`),
    from: Clock.optional().describe("Instead of find: read every word from here, as h:mm:ss or seconds. Pass with to, up to 10 minutes apart."),
    to: Clock.optional().describe("Where the stretch to read ends.")
  }),
  output: z2.object({
    stream: z2.string(),
    status: Hearing,
    matches: z2.array(
      z2.object({
        at: z2.string().describe("h:mm:ss in the stream."),
        start: z2.number().describe("Seconds into the stream the first word starts: a part's start."),
        end: z2.number().describe("Seconds into the stream the last word ends: a part's end."),
        before: z2.string().describe("A few words said just before."),
        said: z2.string(),
        after: z2.string().describe("A few words said just after."),
        watch: z2.string().describe("The place on Twitch, while Twitch keeps the stream.")
      })
    ).optional().describe("Where the words are said, first to last, up to 20."),
    more: z2.boolean().optional().describe("There were more than 20 places: add words to narrow it down."),
    words: z2.array(z2.object({ text: z2.string(), start: z2.number().describe("Seconds into the stream."), end: z2.number() })).optional().describe("Every word said in the stretch."),
    note: z2.string().optional()
  })
});
var saveVodPart = defineTool({
  name: "save_vod_part",
  title: "Cut a part",
  description: "Make a part of a Twitch stream to publish as its own YouTube video, or move one that hasn't gone out yet. Pass a moment from vod_moments, or a start and end. It works on a stream that's still live, up to where it has got (vod_streams' length). It waits in VOD Studio until publish_vod_part sends it. A part is at most 12 hours long.",
  input: z2.object({
    stream: z2.string().min(1).describe("A stream id from vod_streams."),
    moment: z2.string().optional().describe("A moment id from vod_moments: the part takes its stretch and title."),
    start: Clock.optional().describe("Where it starts, as h:mm:ss or seconds. Seconds may be a word's start from vod_words, rounded down to the second it's said in."),
    end: Clock.optional().describe("Where it ends, as h:mm:ss or seconds. Seconds may be a word's end from vod_words, rounded up so the word is said in full."),
    label: z2.string().max(100).optional().describe("What it's about. Fills {game} in the channel's title, and shows in VOD Studio."),
    part: z2.string().optional().describe("An existing part's id, to move it instead of making one.")
  }),
  output: z2.object({ part: Part, length: z2.string() })
});
var publishVodPart = defineTool({
  name: "publish_vod_part",
  title: "Publish a part to YouTube",
  description: "Send a part from VOD Studio to YouTube. plan.video cuts it from the Twitch stream, then it goes out at the day and time given, or as soon as it's cut when they're left out, and shows on the calendar. Title, description and visibility start from the channel's settings in VOD Studio; pass them to change them for this video. Its stream counts against this month's streams if it isn't already.",
  input: z2.object({
    part: z2.string().min(1).describe("A part id from vod_streams or save_vod_part."),
    title: z2.string().max(100).optional().describe("The YouTube title, up to 100 characters. Defaults to the channel's title in VOD Studio."),
    description: z2.string().max(5e3).optional().describe("The YouTube description. Defaults to the channel's."),
    privacy: z2.enum(["public", "unlisted", "private"]).optional().describe("Who can watch. Defaults to the channel's."),
    account: z2.string().optional().describe("A YouTube account id from vod_streams. Defaults to the channel's, or the only one connected."),
    day: z2.string().optional().describe("YYYY-MM-DD in the dashboard time zone. Pass with time, or leave both out to send it once it's cut."),
    time: z2.string().optional().describe("HH:MM in that time zone, 24-hour."),
    thumbnail: z2.string().optional().describe("A picture from the media library by media id, such as media:2f9c1e (a JPEG or PNG up to 2 MB). Left out, YouTube picks it."),
    madeForKids: z2.boolean().optional().describe("Whether it's made for children, as YouTube asks. Default false."),
    tags: z2.array(z2.string().max(100)).max(100).optional()
  }),
  output: z2.object({
    part: z2.string(),
    post: z2.string().describe("The calendar post it becomes once it's cut."),
    title: z2.string(),
    youtube: z2.string().describe("The YouTube channel it goes to."),
    privacy: z2.enum(["public", "unlisted", "private"]),
    when: z2.string().describe("When it goes out: a day and time in the dashboard time zone, or once it's cut."),
    thumbnail: z2.enum(["picture", "youtube"]),
    streamsLeft: z2.int(),
    note: z2.string().optional()
  })
});

// packages/dapi/src/catalog.ts
var catalog = [
  socialAccounts,
  socialSchema,
  tiktokCreator,
  schedulePost,
  copyPost,
  listPosts,
  updatePost,
  askForApproval,
  deletePost,
  publishPost,
  vodStreams,
  vodMoments,
  vodWords,
  saveVodPart,
  publishVodPart
];
var byName = new Map(catalog.map((tool) => [tool.name, tool]));
function toolByName(name) {
  return byName.get(name);
}

// packages/dapi/src/errors.ts
var DapiError = class extends Error {
  code;
  constructor(code, message, options) {
    super(message, options);
    this.name = "DapiError";
    this.code = code;
  }
};
function isDapiError(value) {
  return value instanceof DapiError;
}

// packages/dapi/src/social-accounts.ts
function chooseAccounts(platforms, requested, connected2, nameOf = (platform) => platform) {
  const unique = [...new Set(platforms)];
  if (unique.length === 0) return { ok: false, message: "Pick at least one platform." };
  const byId = new Map(connected2.map((account) => [account.id, account]));
  const label = (account) => `${account.handle} (${account.id})`;
  if (requested && requested.length > 0) {
    const wanted = [...new Set(requested)];
    const missing = wanted.filter((id) => !byId.has(id));
    if (missing.length > 0) {
      return { ok: false, message: `No connected account with id ${missing.join(", ")}. Call social_accounts and use an id from there.` };
    }
    const chosen = wanted.map((id) => byId.get(id));
    const extra = chosen.filter((account) => !unique.includes(account.platform));
    if (extra.length > 0) {
      const names = extra.map((account) => account.handle).join(", ");
      return { ok: false, message: `${names} ${extra.length === 1 ? "is" : "are"} not on a platform in this post.` };
    }
    const choices2 = {};
    const accounts2 = [];
    for (const platform of unique) {
      const ids = chosen.filter((account) => account.platform === platform);
      if (ids.length === 0) {
        const options = connected2.filter((account) => account.platform === platform);
        if (options.length === 0) return { ok: false, message: `Connect ${nameOf(platform)} in Connections first.` };
        return {
          ok: false,
          message: `Pick an account for ${nameOf(platform)}. Connected: ${options.map(label).join(", ")}.`
        };
      }
      choices2[platform] = ids.map((account) => account.id);
      accounts2.push(...ids);
    }
    return { ok: true, choices: choices2, accounts: accounts2 };
  }
  const choices = {};
  const accounts = [];
  for (const platform of unique) {
    const options = connected2.filter((account) => account.platform === platform);
    if (options.length === 0) return { ok: false, message: `Connect ${nameOf(platform)} in Connections first.` };
    if (options.length > 1) {
      return {
        ok: false,
        message: `${nameOf(platform)} has more than one account. Pass the id to use: ${options.map(label).join(", ")}.`
      };
    }
    const only = options[0];
    choices[platform] = [only.id];
    accounts.push(only);
  }
  return { ok: true, choices, accounts };
}

// packages/dapi/src/tiktok.ts
var TIKTOK_MUSIC_USAGE = "https://www.tiktok.com/legal/page/global/music-usage-confirmation/en";
var TIKTOK_BRANDED_POLICY = "https://www.tiktok.com/legal/page/global/bc-policy/en";
function tiktokConsent(branded) {
  return branded ? `By posting, you agree to TikTok's Branded Content Policy (${TIKTOK_BRANDED_POLICY}) and Music Usage Confirmation (${TIKTOK_MUSIC_USAGE}).` : `By posting, you agree to TikTok's Music Usage Confirmation (${TIKTOK_MUSIC_USAGE}).`;
}
function promotionFlags(promotion) {
  return {
    yourBrand: promotion === "your_brand" || promotion === "both",
    brandedContent: promotion === "branded_content" || promotion === "both"
  };
}
var PROMOTION_QUESTION = "TikTok needs to know whether the post promotes something. Ask the user, then pass tiktok.promotion: none; your_brand, when it promotes themselves or their own business (labelled Promotional content); branded_content, when it promotes another brand or a third party (labelled Paid partnership, and it can't be private); or both.";

// packages/dapi/src/tools/analytics.ts
import { z as z3 } from "zod";
var Numbers = z3.object({
  views: z3.int(),
  likes: z3.int(),
  comments: z3.int()
});
var PostedWhen = z3.object({
  posts: z3.int().describe("Posts that went out then."),
  medianViews: z3.int().describe("The middle post's views: a post that took off doesn't sway it."),
  averageViews: z3.int(),
  engagement: z3.number().describe("Likes and comments per view, over those posts.")
});
var analytics = defineTool({
  name: "analytics",
  title: "Analytics",
  description: "Read the person's numbers from the Analytics page: views, likes and comments for each connected account that reports them (TikTok, YouTube, Instagram, Facebook Pages, Threads and LinkedIn Pages), how posts did by the weekday and hour they went out, and their top posts. For YouTube it also says how people found the channel, what they searched for and how many subscribed. Call this before picking days or times from how their posts perform, or when they ask how they're doing. Days and hours are in the dashboard time zone. A post's numbers are its totals so far, so the newest posts have had less time.",
  input: z3.object({
    platform: z3.enum(["tiktok", "youtube", "instagram", "facebook", "threads", "linkedin"]).optional().describe("One network. Omit for every account that reports numbers."),
    account: z3.string().optional().describe("One account id, from social_accounts."),
    days: z3.int().min(7).max(730).optional().describe("How far back to look, counting today. Defaults to 90.")
  }),
  output: z3.object({
    timeZone: z3.string(),
    from: z3.string().describe("First day, YYYY-MM-DD."),
    to: z3.string().describe("Last day, YYYY-MM-DD."),
    accounts: z3.array(
      z3.object({
        platform: z3.string(),
        accountId: z3.string(),
        handle: z3.string(),
        state: z3.string().describe("ready, or why its numbers couldn't be read."),
        totals: Numbers,
        previous: Numbers.describe("The same number of days just before."),
        posts: z3.int(),
        newSubscribers: z3.int().optional().describe("YouTube only, less those who left. Counted a day or two late."),
        foundBy: z3.array(z3.object({ from: z3.string(), views: z3.int() })).optional().describe("YouTube only: what brought people to its videos, most views first."),
        searches: z3.array(z3.object({ words: z3.string(), views: z3.int() })).optional().describe("YouTube only: what people searched for and then watched. Good subjects for the next video, unless it's the channel's own name.")
      })
    ),
    noNumbers: z3.array(z3.string()).describe("Connected accounts whose network doesn't send plan.video its numbers."),
    byWeekday: z3.array(PostedWhen.extend({ weekday: z3.string() })).describe("Monday first; days with no posts are left out."),
    byHour: z3.array(PostedWhen.extend({ hour: z3.string().describe("HH:00, the hour the posts went out.") })),
    topPosts: z3.array(
      Numbers.extend({
        title: z3.string(),
        platform: z3.string(),
        handle: z3.string(),
        postedAt: z3.string().describe("YYYY-MM-DD HH:MM, weekday.")
      })
    ),
    note: z3.string().optional().describe("Why there is little or nothing to go on.")
  })
});

// packages/dapi/src/tools/library.ts
import { z as z4 } from "zod";
var listMedia = defineTool({
  name: "list_media",
  title: "Media library",
  description: "List the videos and pictures in the person's plan.video media library, newest first. Pass an item's media id to schedule_post or update_post as media. Only files in the library can be attached: when the one they want isn't there, ask them to add it in the dashboard's Library.",
  input: z4.object({
    kind: z4.enum(["video", "image"]).optional().describe("Only videos, or only pictures. Omit for both."),
    search: z4.string().optional().describe("Words the file name contains."),
    limit: z4.int().min(1).max(100).optional().describe("How many to return (default 30).")
  }),
  output: z4.object({
    total: z4.int().describe("How many matched before the limit."),
    media: z4.array(
      z4.object({
        id: z4.string().describe("The media id to pass as media, such as media:2f9c1e."),
        name: z4.string(),
        kind: z4.enum(["video", "image"]),
        seconds: z4.number().describe("Length of a video. 0 for a picture."),
        width: z4.int(),
        height: z4.int(),
        bytes: z4.int(),
        added: z4.string().describe("When it was added, as an ISO time."),
        uses: z4.int().describe("How many posts have used it.")
      })
    )
  })
});

// node_modules/solid-js/dist/server.js
var ERROR = /* @__PURE__ */ Symbol("error");
function castError(err) {
  if (err instanceof Error) return err;
  return new Error(typeof err === "string" ? err : "Unknown error", {
    cause: err
  });
}
function handleError(err, owner2 = Owner) {
  const fns = owner2 && owner2.context && owner2.context[ERROR];
  const error = castError(err);
  if (!fns) throw error;
  try {
    for (const f of fns) f(error);
  } catch (e) {
    handleError(e, owner2 && owner2.owner || null);
  }
}
var Owner = null;
function createOwner() {
  const o = {
    owner: Owner,
    context: Owner ? Owner.context : null,
    owned: null,
    cleanups: null
  };
  if (Owner) {
    if (!Owner.owned) Owner.owned = [o];
    else Owner.owned.push(o);
  }
  return o;
}
function createSignal(value, options) {
  return [() => value, (v) => {
    return value = typeof v === "function" ? v(value) : v;
  }];
}
function createMemo(fn, value) {
  Owner = createOwner();
  let v;
  try {
    v = fn(value);
  } catch (err) {
    handleError(err);
  } finally {
    Owner = Owner.owner;
  }
  return () => v;
}
function createContext(defaultValue) {
  const id = /* @__PURE__ */ Symbol("context");
  return {
    id,
    Provider: createProvider(id),
    defaultValue
  };
}
function children(fn) {
  const memo = createMemo(() => resolveChildren(fn()));
  memo.toArray = () => {
    const c = memo();
    return Array.isArray(c) ? c : c != null ? [c] : [];
  };
  return memo;
}
function resolveChildren(children2) {
  if (typeof children2 === "function" && !children2.length) return resolveChildren(children2());
  if (Array.isArray(children2)) {
    const results = [];
    for (let i = 0; i < children2.length; i++) {
      const result = resolveChildren(children2[i]);
      if (Array.isArray(result)) {
        if (result.length < 32768) results.push.apply(results, result);
        else for (let j = 0; j < result.length; j++) results.push(result[j]);
      } else {
        results.push(result);
      }
    }
    return results;
  }
  return children2;
}
function createProvider(id) {
  return function provider(props) {
    return createMemo(() => {
      Owner.context = {
        ...Owner.context,
        [id]: props.value
      };
      return children(() => props.children);
    });
  };
}
var SuspenseContext = createContext();

// apps/web/src/lib/i18n.ts
var LANGUAGES = [
  { code: "en", name: "English" },
  { code: "es", name: "Espa\xF1ol" },
  { code: "fr", name: "Fran\xE7ais" },
  { code: "de", name: "Deutsch" },
  { code: "it", name: "Italiano" },
  { code: "pt-BR", name: "Portugu\xEAs (Brasil)" },
  { code: "nl", name: "Nederlands" },
  { code: "pl", name: "Polski" },
  { code: "tr", name: "T\xFCrk\xE7e" },
  { code: "ja", name: "\u65E5\u672C\u8A9E" },
  { code: "ko", name: "\uD55C\uAD6D\uC5B4" },
  { code: "zh-CN", name: "\u7B80\u4F53\u4E2D\u6587" }
];
var isLanguage = (code) => LANGUAGES.some((entry) => entry.code === code);
var page = () => globalThis.document?.documentElement;
function startingLanguage() {
  const code = page()?.lang;
  return isLanguage(code) ? code : "en";
}
var [language, setLanguageSignal] = createSignal(startingLanguage());
var [catalog2, setCatalog] = createSignal(null);
var CONTEXT = "";
var keyOf = (source) => typeof source === "string" ? source : `${source.context}${CONTEXT}${source.message}`;
var english = 0;
function inEnglish(read) {
  english++;
  try {
    return read();
  } finally {
    english--;
  }
}
var current = () => english ? "en" : language();
function lookup(source) {
  const key = keyOf(source);
  const translated = english ? void 0 : catalog2()?.[key];
  if (translated) return translated;
  if (typeof source !== "string") return source.message;
  const cut = key.indexOf(CONTEXT);
  return cut === -1 ? key : key.slice(cut + 1);
}
function msg(source) {
  return keyOf(source);
}
function t(source, values) {
  const message = lookup(source);
  return values ? format(message, values, (text) => text) : message;
}
var pluralRules = /* @__PURE__ */ new Map();
function pluralRule(type, value) {
  const code = current();
  const key = `${code}:${type}`;
  let rules = pluralRules.get(key);
  if (!rules) pluralRules.set(key, rules = new Intl.PluralRules(code, { type }));
  return rules.select(value);
}
function closing(text, open) {
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    if (text[index] === "{") depth++;
    else if (text[index] === "}" && --depth === 0) return index;
  }
  return -1;
}
function branches(text) {
  const found = {};
  let index = 0;
  for (; ; ) {
    while (/\s/.test(text[index] ?? "")) index++;
    if (index >= text.length) return found;
    const start = index;
    while (index < text.length && !/[\s{]/.test(text[index])) index++;
    const key = text.slice(start, index);
    while (/\s/.test(text[index] ?? "")) index++;
    if (!key || text[index] !== "{") return void 0;
    const end = closing(text, index);
    if (end === -1) return void 0;
    found[key] = text.slice(index + 1, end);
    index = end + 1;
  }
}
function argument(inner, values, insert) {
  const [name, type, ...rest] = inner.split(",");
  const key = name.trim();
  if (!(key in values)) return void 0;
  const value = values[key];
  if (type === void 0) return insert(value == null ? "" : String(value));
  const options = branches(rest.join(","));
  if (!options) return void 0;
  switch (type.trim()) {
    case "plural":
    case "selectordinal": {
      const count = Number(value);
      const branch = options[`=${count}`] ?? options[pluralRule(type.trim() === "plural" ? "cardinal" : "ordinal", count)] ?? options.other;
      return branch === void 0 ? void 0 : format(branch, values, insert, insert(String(value)));
    }
    case "select": {
      const branch = options[String(value)] ?? options.other;
      return branch === void 0 ? void 0 : format(branch, values, insert);
    }
  }
  return void 0;
}
function format(message, values, insert, count) {
  let out = "";
  let index = 0;
  while (index < message.length) {
    const char = message[index];
    if (char === "#" && count !== void 0) {
      out += count;
      index++;
    } else if (char === "{") {
      const end = closing(message, index);
      if (end === -1) return out + message.slice(index);
      out += argument(message.slice(index + 1, end), values, insert) ?? message.slice(index, end + 1);
      index = end + 1;
    } else {
      out += char;
      index++;
    }
  }
  return out;
}
function intlLocale(english2) {
  const code = current();
  return code === "en" ? english2 : code;
}
function localized(make, english2) {
  const made = /* @__PURE__ */ new Map();
  return () => {
    const code = language() && current();
    if (!made.has(code)) made.set(code, make(code === "en" ? english2 : code));
    return made.get(code);
  };
}

// apps/web/src/lib/account-sync-bus.ts
var pending = Promise.resolve();
var teamPending = Promise.resolve();
var postsPending = Promise.resolve();
var [notificationTick, setNotificationTick] = createSignal(0);
var [accountRead, setAccountRead] = createSignal(false);

// apps/web/src/lib/time-zone.ts
var STORAGE_KEY = "plan.video.time-zone";
var deviceZone;
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") deviceZone = void 0;
  });
}
function deviceTimeZone() {
  return deviceZone ??= Intl.DateTimeFormat().resolvedOptions().timeZone;
}
function isZone(zone) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
var timeZoneKey = (userId) => userId ? `${STORAGE_KEY}.${userId}` : STORAGE_KEY;
var owner = null;
function readSaved() {
  try {
    const saved = localStorage.getItem(timeZoneKey(owner));
    return saved && isZone(saved) ? saved : null;
  } catch {
    return null;
  }
}
var [chosenZone, setChosenZone] = createSignal(readSaved());
var fixedZone = null;
function timeZone() {
  return fixedZone ?? chosenZone() ?? deviceTimeZone();
}
function inTimeZone(zone, run) {
  const before = fixedZone;
  fixedZone = isZone(zone) ? zone : "UTC";
  try {
    return run();
  } finally {
    fixedZone = before;
  }
}
var partFormatters = /* @__PURE__ */ new Map();
function partFormatter(zone) {
  let formatter = partFormatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      weekday: "short"
    });
    partFormatters.set(zone, formatter);
  }
  return formatter;
}
var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function zonedParts(moment, zone = timeZone()) {
  const parts = {};
  for (const part of partFormatter(zone).formatToParts(moment)) parts[part.type] = part.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month) - 1,
    date: Number(parts.day),
    hours: Number(parts.hour) % 24,
    minutes: Number(parts.minute),
    seconds: Number(parts.second),
    weekday: WEEKDAYS.indexOf(parts.weekday)
  };
}
function offsetAt(time, zone) {
  const parts = zonedParts(time, zone);
  const wall = Date.UTC(parts.year, parts.month, parts.date, parts.hours, parts.minutes, parts.seconds);
  return wall - Math.floor(time / 1e3) * 1e3;
}
function zonedTime(year, month, date = 1, hours = 0, minutes = 0, zone = timeZone()) {
  const wall = Date.UTC(year, month, date, hours, minutes);
  const first = wall - offsetAt(wall, zone);
  const second = wall - offsetAt(first, zone);
  return second + offsetAt(second, zone) === wall ? second : Math.max(first, second);
}
var pad = (value) => String(value).padStart(2, "0");
function dayKeyAt(moment, zone = timeZone()) {
  const parts = zonedParts(moment, zone);
  return `${parts.year}-${pad(parts.month + 1)}-${pad(parts.date)}`;
}
function clockAt(moment, zone = timeZone()) {
  const parts = zonedParts(moment, zone);
  return `${pad(parts.hours)}:${pad(parts.minutes)}`;
}
function momentOf(day, time = "00:00", zone = timeZone()) {
  const [year, month, date] = day.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  if (![year, month, date, hours, minutes].every(Number.isFinite)) return null;
  return new Date(zonedTime(year, month - 1, date, hours, minutes, zone));
}

// apps/web/src/components/calendar/utils.ts
var dayFormatter = localized((locale) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", weekday: "short", timeZone: "UTC" }), "en-GB");
var dayLongFormatter = localized((locale) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", weekday: "long", timeZone: "UTC" }), "en-GB");
var monthFormatter = localized((locale) => new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }), "en-GB");
var weekdayFormatter = localized((locale) => new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }), "en-GB");
function dateFromKey(value) {
  return /* @__PURE__ */ new Date(`${value}T00:00:00.000Z`);
}
function dateKey(date) {
  return date.toISOString().slice(0, 10);
}
function isDateKey(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = dateFromKey(value);
  return !Number.isNaN(date.valueOf()) && dateKey(date) === value;
}
function shiftDay(value, direction) {
  const date = dateFromKey(value);
  date.setUTCDate(date.getUTCDate() + direction);
  return dateKey(date);
}
var WEEKDAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
function isWeekdayName(recurrence) {
  return WEEKDAY_NAMES.includes(recurrence);
}
function everyRecurrence(every, unit) {
  return `every:${every}:${unit}`;
}
function parseRecurrence(recurrence) {
  if (!recurrence) return null;
  if (recurrence === "weekday") return { unit: "weekday" };
  if (isWeekdayName(recurrence)) return { unit: "week", every: 1 };
  const match = /^every:(\d{1,2}):(day|week|month)$/.exec(recurrence);
  const every = Number(match?.[1]);
  return match && every >= 1 ? { unit: match[2], every } : null;
}
function daysBetween(from, to) {
  return Math.round((dateFromKey(to).getTime() - dateFromKey(from).getTime()) / 864e5);
}
var monthIndex = (date) => date.getUTCFullYear() * 12 + date.getUTCMonth();
var monthLength = (date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
function matchesRecurrence(recurrence, day, first) {
  const date = dateFromKey(day);
  const weekday = date.getUTCDay();
  if (isWeekdayName(recurrence)) return recurrence === WEEKDAY_NAMES[weekday];
  const cadence = parseRecurrence(recurrence);
  if (!cadence || day < first) return false;
  if (cadence.unit === "weekday") return weekday >= 1 && weekday <= 5;
  if (cadence.unit === "day") return daysBetween(first, day) % cadence.every === 0;
  if (cadence.unit === "week") return daysBetween(first, day) % (7 * cadence.every) === 0;
  const start = dateFromKey(first);
  if ((monthIndex(date) - monthIndex(start)) % cadence.every !== 0) return false;
  return date.getUTCDate() === Math.min(start.getUTCDate(), monthLength(date));
}
var CADENCE_LABELS = {
  named: msg("Every {weekday}"),
  weekday: msg("Every weekday"),
  day: msg("{count, plural, =1 {Every day} other {Every # days}}"),
  week: msg("{count, plural, =1 {Every week} other {Every # weeks}}"),
  month: msg("{count, plural, =1 {Every month} other {Every # months}}"),
  weekOn: msg("{count, plural, =1 {Every {weekday}} other {Every # weeks on {weekday}}}"),
  monthOn: msg(
    "{count, plural, =1 {Every month on the {day, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}} other {Every # months on the {day, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}}}"
  )
};
var CADENCE_PHRASES = {
  named: msg("every {weekday}"),
  weekday: msg("every weekday"),
  day: msg("{count, plural, =1 {every day} other {every # days}}"),
  week: msg("{count, plural, =1 {every week} other {every # weeks}}"),
  month: msg("{count, plural, =1 {every month} other {every # months}}"),
  weekOn: msg("{count, plural, =1 {every {weekday}} other {every # weeks on {weekday}}}"),
  monthOn: msg(
    "{count, plural, =1 {every month on the {day, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}} other {every # months on the {day, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}}}"
  )
};
var RUN_SEARCH_DAYS = 3100;
function nthRunDay(recurrence, first, count) {
  let found = 0;
  for (let offset = 0; offset <= RUN_SEARCH_DAYS; offset++) {
    const day = shiftDay(first, offset);
    if (matchesRecurrence(recurrence, day, first) && ++found === count) return day;
  }
  return null;
}
function resolveRepeatEnd(end, recurrence, first) {
  const on = /^on:(\d{4}-\d{2}-\d{2})$/.exec(end ?? "")?.[1];
  if (on) return on;
  const after = Number(/^after:(\d{1,2})$/.exec(end ?? "")?.[1]);
  return after >= 1 ? nthRunDay(recurrence, first, after) : null;
}
var HOUR_HEIGHT = 64;
var MIN_CHIP_HEIGHT = 42;
var START_HOUR = 6;
var HOURS = Array.from({ length: 24 }, (_, index) => (START_HOUR + index) % 24);
var START_MINUTES = START_HOUR * 60;
var END_MINUTES = (24 + START_HOUR) * 60;
var GRID_HEIGHT = HOURS.length * HOUR_HEIGHT;
var MIDNIGHT_LINE = (24 * 60 - START_MINUTES) / 60 * HOUR_HEIGHT;
var DEFAULT_SCROLL_TOP = (8 * 60 - START_MINUTES) / 60 * HOUR_HEIGHT;
var DURATION_OPTIONS = [15, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720, 24 * 60];
var MIN_PACK_DURATION = Math.ceil((MIN_CHIP_HEIGHT + 3) / HOUR_HEIGHT * 60);
var CALENDAR_COLOR_PRESETS = [
  "rose",
  "orange",
  "amber",
  "green",
  "teal",
  "cyan",
  "sky",
  "blue",
  "indigo",
  "violet",
  "fuchsia",
  "magenta",
  "pink"
];
var PRESETS = new Set(CALENDAR_COLOR_PRESETS);
var STATUS_OPTIONS = [
  { label: msg("Draft"), value: "draft" },
  { label: msg("Scheduled"), value: "scheduled" },
  { label: msg("Posted"), value: "posted" }
];
var STATUS_FILTERS = [
  { label: msg("All"), value: "all" },
  ...STATUS_OPTIONS
];
var PLATFORMS = [
  { id: "x", name: "Twitter/X", short: "X" },
  { id: "instagram", name: "Instagram", short: "IG" },
  { id: "tiktok", name: "TikTok", short: "TT" },
  { id: "youtube", name: "YouTube", short: "YT" },
  { id: "linkedin", name: "LinkedIn", short: "in" },
  { id: "facebook", name: "Facebook", short: "FB" },
  { id: "threads", name: "Threads", short: "TH" },
  { id: "bluesky", name: "Bluesky", short: "BS" },
  { id: "pinterest", name: "Pinterest", short: "PI" }
];
var PLATFORM_IDS = new Set(PLATFORMS.map((platform) => platform.id));
function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// apps/web/src/lib/monthly-posts.ts
var MONTH_MS = 30 * 24 * 60 * 6e4;
var AHEAD_DAYS = 400;
var [sent, setSent] = createSignal([]);
function runTimes(post, zone, after) {
  if (post.status !== "scheduled" || post.paused || !isDateKey(post.day)) return [];
  const time = post.allDay ? "00:00" : post.start;
  const here = post.timeZone || zone;
  if (!post.recurrence) {
    const at = momentOf(post.day, time, here)?.getTime();
    return at !== void 0 && at >= after ? [at] : [];
  }
  const end = isDateKey(post.recurrenceEnd) ? post.recurrenceEnd : null;
  const skipped = new Set(post.recurrenceExceptions ?? []);
  const yesterday = dayKeyAt(after - 24 * 60 * 6e4, here);
  const times = [];
  let day = post.day > yesterday ? post.day : yesterday;
  for (let step = 0; step < AHEAD_DAYS && !(end && day > end); step++, day = shiftDay(day, 1)) {
    if (skipped.has(day) || !matchesRecurrence(post.recurrence, day, post.day)) continue;
    const at = momentOf(day, time, here)?.getTime();
    if (at !== void 0 && at >= after) times.push(at);
  }
  return times;
}
function overMonth(counted, added, most) {
  if (!added.length) return false;
  const all = [...counted, ...added].sort((a, b) => a - b);
  let from = 0;
  for (let to = 0; to < all.length; to++) {
    const end = all[to];
    while (all[from] < end - MONTH_MS) from++;
    if (to - from + 1 > most && added.some((at) => at >= end - MONTH_MS && at <= end)) return true;
  }
  return false;
}
function within(next, before) {
  const left = [...before];
  for (const at of next) {
    const index = left.indexOf(at);
    if (index < 0) return false;
    left.splice(index, 1);
  }
  return true;
}
function roomNow(counted, at, most) {
  return Math.max(0, most - counted.filter((time) => time > at - MONTH_MS && time < at + MONTH_MS).length);
}

// apps/web/src/lib/plans.ts
var FREE_POSTS_PER_MONTH = 10;
var [scheduledLimit, setScheduledLimit] = createSignal();
var [accountsLimit, setAccountsLimit] = createSignal();
var YEARLY_SAVING = msg("(-20% off)");
var EUROPE = /^(Europe\/|Asia\/(Nicosia|Famagusta)$|Atlantic\/(Canary|Madeira|Azores|Faroe|Reykjavik)$|Arctic\/)/;
var INDIA = /^Asia\/(Kolkata|Calcutta)$/;
function currencyFor(timeZone2) {
  if (timeZone2 && EUROPE.test(timeZone2)) return "eur";
  return timeZone2 && INDIA.test(timeZone2) ? "inr" : "usd";
}
function startingCurrency() {
  if (!globalThis.document) return "usd";
  try {
    return currencyFor(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return "usd";
  }
}
var [currency, setCurrencySignal] = createSignal(startingCurrency());
function local(dollarsOrEuros, rupees) {
  return currency() === "inr" ? rupees : dollarsOrEuros;
}
function extraAccountPrice() {
  return local(1, 99);
}
var PLANS = [
  {
    id: "free",
    name: msg("Free"),
    text: msg("For trying it out."),
    price: { monthly: 0, yearly: 0 },
    accounts: 3,
    captionHours: 0.25,
    clipScans: 1,
    vodStreams: 1,
    features: [
      msg("Clip Studio, 1 stream to try"),
      msg("VOD Studio, 1 stream to try"),
      msg("Video editor, with a watermark"),
      msg("10 posts a month"),
      msg("Every network but X"),
      msg("3 social accounts"),
      msg("5 GB storage"),
      msg("Posts, carousels, stories and videos"),
      msg("Multiple accounts per network")
    ]
  },
  {
    id: "creator",
    name: msg("Creator"),
    text: msg("For creators who post every day."),
    get price() {
      return local({ monthly: 19, yearly: 15 }, { monthly: 1999, yearly: 1599 });
    },
    accounts: 15,
    captionHours: 10,
    clipScans: 30,
    vodStreams: 30,
    builds: msg("Free"),
    features: [
      msg("Clip Studio, 30 streams a month"),
      msg("VOD Studio, 30 streams a month"),
      msg("Video editor, 4K with no watermark"),
      msg("Unlimited posts per month"),
      msg("150 posts to X a month"),
      msg("15 social accounts"),
      msg("50 GB storage"),
      msg("Bulk and CSV scheduling"),
      msg("Templates and saved captions"),
      msg("Client preview links"),
      msg("Client connect links")
    ],
    recommended: true
  },
  {
    id: "pro",
    name: msg("Pro"),
    text: msg("For running several brands."),
    get price() {
      return local({ monthly: 39, yearly: 31 }, { monthly: 4199, yearly: 3299 });
    },
    accounts: 40,
    captionHours: 20,
    clipScans: 100,
    vodStreams: 100,
    builds: msg("Creator"),
    features: [msg("Clip Studio, 100 streams a month"), msg("VOD Studio, 100 streams a month"), msg("Unlimited team members"), msg("400 posts to X a month"), msg("40 social accounts"), msg("150 GB storage")]
  },
  {
    id: "agency",
    name: msg("Agency"),
    text: msg("For agencies and clients."),
    get price() {
      return local({ monthly: 99, yearly: 79 }, { monthly: 10599, yearly: 8399 });
    },
    accounts: 100,
    captionHours: 40,
    clipScans: 200,
    vodStreams: 200,
    builds: msg("Pro"),
    features: [msg("Clip Studio, 200 streams a month"), msg("VOD Studio, 200 streams a month"), msg("100 social accounts, then {price} each"), msg("800 posts to X a month"), msg("250 GB storage")],
    extraAccounts: {
      included: 100,
      get price() {
        return extraAccountPrice();
      }
    }
  }
];
var FREE = PLANS[0];
var STREAM_PRICES = [
  { streams: 20, price: { monthly: 15, yearly: 12 }, rupees: { monthly: 1599, yearly: 1299 } },
  { streams: 30, price: { monthly: 20, yearly: 16 }, rupees: { monthly: 2099, yearly: 1699 } },
  { streams: 50, price: { monthly: 29, yearly: 23 }, rupees: { monthly: 3099, yearly: 2499 } },
  { streams: 100, price: { monthly: 49, yearly: 39 }, rupees: { monthly: 5199, yearly: 4199 } },
  { streams: 200, price: { monthly: 89, yearly: 71 }, rupees: { monthly: 9499, yearly: 7599 } }
];
var STREAM_STEPS = STREAM_PRICES.map((step) => step.streams);
function creatorWith(streams) {
  const step = STREAM_PRICES.find((item) => item.streams >= streams) ?? STREAM_PRICES.at(-1);
  return {
    id: "creator",
    name: msg("Creator"),
    text: msg("For creators who post every day."),
    get price() {
      return local(step.price, step.rupees);
    },
    accounts: 15,
    captionHours: 10,
    clipScans: step.streams,
    vodStreams: step.streams,
    features: []
  };
}
var CREATOR = creatorWith(STREAM_STEPS[0]);

// apps/web/src/lib/social.ts
var POST_KINDS = [
  { id: "text", name: msg("Text"), plural: "text posts" },
  { id: "image", name: msg("Image"), plural: "image posts" },
  { id: "video", name: msg("Video"), plural: "video posts" },
  { id: "story", name: msg("Story"), plural: "stories" }
];
var STORY_MAX_SECONDS = 60;
var MB = 1024 * 1024;
var INSTAGRAM_STORY_MAX_BYTES = 100 * MB;
var PUBLISHING_PLATFORMS = ["tiktok", "youtube", "bluesky", "linkedin", "x", "instagram", "facebook", "threads"];
var SOCIAL_PLATFORMS = [
  {
    id: "tiktok",
    name: "TikTok",
    background: "#000000",
    logo: "M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z",
    captionLimit: 4e3,
    maxVideoSeconds: 10 * 60,
    maxVideoBytes: 200 * MB,
    maxImages: 35,
    customCover: true,
    kinds: ["image", "video"],
    vertical: true
  },
  {
    id: "instagram",
    name: "Instagram",
    background: "radial-gradient(circle at 30% 107%, #fdf497 0%, #fdf497 5%, #fd5949 45%, #d6249f 60%, #285aeb 90%)",
    logo: "M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077",
    captionLimit: 2200,
    maxVideoSeconds: 3 * 60,
    maxVideoBytes: 300 * MB,
    maxImages: 35,
    publishedImages: 10,
    imageAspect: { min: 4 / 5, max: 1.91 },
    customCover: true,
    kinds: ["image", "video", "story"],
    vertical: true,
    maxHashtags: 30
  },
  {
    id: "youtube",
    name: "YouTube",
    background: "#FF0000",
    logo: "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z",
    captionLimit: 5e3,
    title: { limit: 100, required: true, cutOff: 60 },
    maxVideoSeconds: 12 * 60 * 60,
    maxImages: 0,
    kinds: ["video"],
    vertical: false,
    maxHashtags: 60
  },
  {
    id: "x",
    name: "Twitter/X",
    background: "#000000",
    logo: "M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z",
    captionLimit: 280,
    maxVideoSeconds: 20 * 60,
    maxImages: 4,
    kinds: ["text", "image", "video"],
    vertical: false
  },
  {
    id: "facebook",
    name: "Facebook",
    background: "#0866FF",
    logo: "M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z",
    captionLimit: 63206,
    maxVideoSeconds: 240 * 60,
    maxImages: 10,
    kinds: ["text", "image", "video", "story"],
    vertical: false
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    background: "#0A66C2",
    logo: "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z",
    captionLimit: 3e3,
    maxVideoSeconds: 15 * 60,
    maxVideoBytes: 200 * MB,
    maxImages: 20,
    kinds: ["text", "image", "video"],
    vertical: false
  },
  {
    id: "threads",
    name: "Threads",
    background: "#000000",
    logo: "M18.263 11.097c-.03-3.486-1.92-5.586-5.111-5.586-2.13 0-3.922.963-4.863 2.499l2.062 1.438c.535-.843 1.272-1.543 2.628-1.543 1.528 0 2.318.85 2.544 2.431a15 15 0 0 0-2.236-.173c-4.125 0-6.068 1.867-6.068 4.336s1.943 3.99 4.804 3.99c3.139 0 5.013-2.115 5.781-4.735.798.361 1.348 1.204 1.348 2.47 0 3.387-3.907 5.232-7.22 5.232-4.885 0-8.077-3.207-8.077-8.424 0-6.392 4.223-10.487 9.9-10.487 3.808 0 5.69 1.671 6.97 3.914l2.108-1.475C21.44 2.078 18.331 0 13.663 0 6.227 0 1.168 5.277 1.168 12.934c0 7 4.953 11.066 10.856 11.066 4.878 0 9.809-2.846 9.809-7.716 0-2.545-1.46-4.231-3.569-5.187m-6.33 4.855c-1.077 0-2.026-.512-2.026-1.453 0-1.483 1.822-1.934 3.606-1.934.678 0 1.34.045 1.927.173-.422 1.927-1.671 3.215-3.508 3.214Z",
    captionLimit: 500,
    maxVideoSeconds: 5 * 60,
    maxImages: 20,
    kinds: ["text", "image", "video"],
    vertical: false
  },
  {
    id: "bluesky",
    name: "Bluesky",
    background: "#1185FE",
    logo: "M5.202 2.857C7.954 4.922 10.913 9.11 12 11.358c1.087-2.247 4.046-6.436 6.798-8.501C20.783 1.366 24 .213 24 3.883c0 .732-.42 6.156-.667 7.037-.856 3.061-3.978 3.842-6.755 3.37 4.854.826 6.089 3.562 3.422 6.299-5.065 5.196-7.28-1.304-7.847-2.97-.104-.305-.152-.448-.153-.327 0-.121-.05.022-.153.327-.568 1.666-2.782 8.166-7.847 2.97-2.667-2.737-1.432-5.473 3.422-6.3-2.777.473-5.899-.308-6.755-3.369C.42 10.04 0 4.615 0 3.883c0-3.67 3.217-2.517 5.202-1.026",
    captionLimit: 300,
    maxVideoSeconds: 3 * 60,
    maxVideoBytes: 100 * MB,
    maxImages: 4,
    kinds: ["text", "image", "video"],
    vertical: false
  },
  {
    id: "pinterest",
    name: "Pinterest",
    background: "#E60023",
    logo: "M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.099.12.112.225.085.345-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.401.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.354-.629-2.758-1.379l-.749 2.848c-.269 1.045-1.004 2.352-1.498 3.146 1.123.345 2.306.535 3.55.535 6.607 0 11.985-5.365 11.985-11.987C23.97 5.39 18.592.026 11.985.026L12.017 0z",
    captionLimit: 500,
    title: { limit: 100, required: false },
    maxVideoSeconds: 15 * 60,
    maxImages: 5,
    customCover: true,
    kinds: ["image", "video"],
    vertical: false
  }
];
var PLATFORM_IDS2 = SOCIAL_PLATFORMS.map((platform) => platform.id);
function socialPlatform(id) {
  return SOCIAL_PLATFORMS.find((platform) => platform.id === id);
}
var NAME_LIST = localized((locale) => new Intl.ListFormat(locale, { type: "conjunction" }), "en-GB");
function listNames(ids) {
  const names = ids.map((id) => socialPlatform(id).name);
  if (names.length <= 1) return names.join("");
  if (names.length > 3) return NAME_LIST().format([...names.slice(0, 2), t("{count, plural, one {# more} other {# more}}", { count: names.length - 2 })]);
  return NAME_LIST().format(names);
}
function sortPlatforms(ids) {
  const picked = new Set(ids);
  return PLATFORM_IDS2.filter((id) => picked.has(id));
}
function captionLength(text) {
  return [...text].length;
}
var X_URL = new RegExp("(?<![\\p{L}\\p{N}@.])(?:https?:\\/\\/)?(?:[\\p{L}\\p{N}-]+\\.)+\\p{L}{2,}(?::\\d+)?(?:\\/\\S*)?", "gu");
var X_EMOJI = new RegExp("\\p{RI}\\p{RI}|[#*0-9]\\uFE0F?\\u20E3|\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})*(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})*)*", "gu");
var X_LIGHT = [
  [0, 4351],
  [8192, 8205],
  [8208, 8223],
  [8242, 8247]
];
function xLength(text) {
  let length = 0;
  const rest = text.normalize("NFC").replace(X_URL, () => (length += 23, "\0")).replace(X_EMOJI, () => (length += 2, "\0"));
  for (const char of rest) {
    const code = char.codePointAt(0);
    if (code) length += X_LIGHT.some(([low, high]) => code >= low && code <= high) ? 1 : 2;
  }
  return length;
}
var captionLengthOn = (network, text) => network === "x" ? xLength(text) : captionLength(text);
function hashtagCount(text) {
  return text.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
}
function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}
function picturesOut(id) {
  const platform = socialPlatform(id);
  return Math.min(platform.maxImages, platform.publishedImages ?? platform.maxImages);
}
function settingsIssues(id, settings, add2) {
  if (id === "tiktok") {
    if (settings.tiktok.inbox) return;
    const { disclose, yourBrand, brandedContent, privacy } = settings.tiktok;
    if (!privacy) add2("error", t("Pick who can watch."));
    if (disclose && !yourBrand && !brandedContent) {
      add2("error", t("You need to indicate if your content promotes yourself, a third party, or both."));
    }
    if (disclose && brandedContent && privacy === "private") add2("error", t("Branded content visibility cannot be set to private."));
  }
  if (id === "youtube" && youtubeTagsLength(settings.youtube.tags) > YOUTUBE_TAGS_LIMIT) {
    add2("error", t("Tags are over the {limit} character limit.", { limit: YOUTUBE_TAGS_LIMIT }));
  }
  if (id === "youtube" && settings.youtube.tags.some((tag) => captionLength(tag) > 30)) {
    add2("error", t("A YouTube tag can be 30 characters."));
  }
  if (id === "instagram" && settings.instagram.collaborators.length > INSTAGRAM_MAX_COLLABORATORS) {
    add2("error", t("Takes up to {count, plural, one {# collaborator} other {# collaborators}}.", { count: INSTAGRAM_MAX_COLLABORATORS }));
  }
  if (id === "x" && settings.x.community.trim() && !xCommunityId(settings.x.community)) {
    add2("error", t("Paste the community's link, like x.com/i/communities/\u2026"));
  }
  if (id === "pinterest" && !settings.pinterest.board.trim()) add2("error", t("Pick a board."));
}
function checkPost(input) {
  const issues = [];
  for (const id of input.platforms) {
    const platform = socialPlatform(id);
    const media = input.media(id);
    const add2 = (level, message, crop) => issues.push({ platform: id, level, message, crop });
    if (!platform.kinds.includes(input.kind)) {
      if (input.kind === "text") add2("error", platform.kinds.includes("image") ? t("Add a video or pictures.") : t("Add a video."));
      else add2("error", t("Doesn't take {kind, select, image {image posts} video {video posts} story {stories} other {text posts}}.", { kind: input.kind }));
      continue;
    }
    if (input.settings && input.kind !== "story") settingsIssues(id, input.settings, add2);
    if (input.kind === "story") {
      if (!media) add2("error", t("Needs a picture or a video."));
      else if (media.kind === "images" && media.count > 1) add2("error", t("A story takes one picture."));
      else if (media.kind === "video" && media.duration > STORY_MAX_SECONDS) {
        add2("error", t("Story videos can be up to {duration}.", { duration: formatDuration(STORY_MAX_SECONDS) }));
      } else if (id === "instagram" && media.kind === "video" && tooLarge(media, INSTAGRAM_STORY_MAX_BYTES)) {
        add2("error", t("Story videos can be up to {size} MB.", { size: INSTAGRAM_STORY_MAX_BYTES / MB }));
      }
      if (media && media.width > 0 && !isAspect(media.width, media.height, 9 / 16)) add2("warning", t("Not 9:16, so it shows with bars."));
      continue;
    }
    const caption = input.caption(id);
    const length = captionLengthOn(id, caption);
    if (length > platform.captionLimit) {
      add2(
        "error",
        t("Caption is {over} over the {limit} limit.", {
          over: (length - platform.captionLimit).toLocaleString(intlLocale()),
          limit: platform.captionLimit.toLocaleString(intlLocale())
        })
      );
    }
    if (platform.maxHashtags && hashtagCount(caption) > platform.maxHashtags) {
      add2("error", t("Takes up to {count, plural, one {# hashtag} other {# hashtags}}.", { count: platform.maxHashtags }));
    }
    if (platform.title) {
      const title = input.title(id).trim();
      if (platform.title.required && !title) add2("error", t("Needs a title."));
      const length2 = captionLength(title);
      if (length2 > platform.title.limit) add2("error", t("Title is over the {limit} limit.", { limit: platform.title.limit }));
      else if (platform.title.cutOff && length2 > platform.title.cutOff) {
        add2("warning", t("Titles over {count, plural, one {# character} other {# characters}} get cut off in search.", { count: platform.title.cutOff }));
      }
    }
    if (input.kind === "text") {
      if (!caption.trim()) add2("error", t("Needs some text."));
      continue;
    }
    if (!media) {
      add2("error", input.kind === "image" ? t("Needs a picture.") : t("Needs a video."));
      continue;
    }
    if (media.kind === "images") {
      const out = picturesOut(id);
      if (media.count > out) {
        const skipped = media.count - out;
        add2(
          "warning",
          t("Takes the first {count, plural, one {# picture} other {# pictures}} and skips the other {skipped, plural, =1 {one} other {#}}.", { count: out, skipped })
        );
      }
      if (platform.imageAspect && media.count > 0) {
        const aspect = media.width / media.height;
        if (aspect < platform.imageAspect.min || aspect > platform.imageAspect.max) add2("warning", t("The first picture is cropped to fit."), true);
        if (media.count > 1 && media.mixedShapes) add2("warning", t("Pictures are cropped to the first one's shape."));
      }
    } else if (media.duration > platform.maxVideoSeconds) {
      add2("error", t("Videos can be up to {duration}.", { duration: formatDuration(platform.maxVideoSeconds) }));
    } else if (tooLarge(media, platform.maxVideoBytes)) {
      add2("error", videoSizeLimit(id));
    }
    const cropped = media.kind === "images" && platform.imageAspect;
    if (platform.vertical && !cropped && media.width > 0 && media.height > 0 && media.width / media.height > 0.8) {
      add2("warning", t("Not vertical, so it plays with bars."));
    }
  }
  return issues;
}
var tooLarge = (media, most) => !!most && !!media.bytes && media.bytes > most;
var videoSizeLimit = (id) => t("Videos can be up to {size} MB.", { size: (socialPlatform(id).maxVideoBytes ?? 0) / MB });
function isAspect(width, height, ratio) {
  return width > 0 && height > 0 && Math.abs(width / height / ratio - 1) < 0.02;
}
function youtubeFormat(media) {
  return media?.kind === "video" && isAspect(media.width, media.height, 9 / 16) && media.duration <= 180 ? "short" : "video";
}
function youtubePostSettings(settings, description = "", extra) {
  return {
    title: [...(extra?.title ?? settings.youtube.title).trim()].slice(0, 100).join(""),
    description: [...description].slice(0, 5e3).join(""),
    privacy: settings.youtube.privacy,
    madeForKids: settings.youtube.madeForKids,
    // A copy: the form's tags are a live store array, which the browser can't save.
    tags: [...settings.youtube.tags],
    ...extra?.short ? { short: true } : {}
  };
}
function defaultPlatformSettings() {
  return {
    tiktok: { privacy: null, comments: false, duet: false, stitch: false, disclose: false, yourBrand: false, brandedContent: false, inbox: false },
    instagram: { shareToFeed: true, collaborators: [], trial: null },
    youtube: { title: "", privacy: "public", madeForKids: false, tags: [] },
    x: { replies: "everyone", community: "" },
    pinterest: { title: "", link: "", board: "" }
  };
}
var INSTAGRAM_MAX_COLLABORATORS = 3;
var YOUTUBE_TAGS_LIMIT = 500;
function youtubeTag(raw) {
  const tag = raw.trim().replace(/^#+/, "").replace(/\s+/g, " ");
  return tag || null;
}
function youtubeTagsLength(tags) {
  return tags.reduce((sum2, tag, index) => sum2 + captionLength(tag) + (tag.includes(" ") ? 2 : 0) + (index ? 1 : 0), 0);
}
function xCommunityId(raw) {
  const text = raw.trim();
  if (/^\d{5,19}$/.test(text)) return text;
  return text.match(/^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:twitter|x)\.com\/i\/communities\/(\d{5,19})\/?(?:[?#]\S*)?$/i)?.[1] ?? null;
}

// apps/web/src/lib/thread.ts
var THREAD_PLATFORMS = ["x", "linkedin", "bluesky"];
var REPLY_MEDIA_PLATFORMS = ["x", "bluesky"];
var REPLY_LIMITS = { x: 280, bluesky: 300, linkedin: 1250 };
var replyLimit = (id) => REPLY_LIMITS[id] ?? socialPlatform(id).captionLimit;
var REPLY_DELAYS = [
  { minutes: 0, label: msg("Right away") },
  { minutes: 1, label: msg("1 minute") },
  { minutes: 5, label: msg("5 minutes") },
  { minutes: 15, label: msg("15 minutes") },
  { minutes: 30, label: msg("30 minutes") },
  { minutes: 60, label: msg("1 hour") },
  { minutes: 180, label: msg("3 hours") },
  { minutes: 360, label: msg("6 hours") },
  { minutes: 720, label: msg("12 hours") },
  { minutes: 1440, label: msg("1 day") }
];
var threadPlatforms = (platforms) => THREAD_PLATFORMS.filter((id) => platforms.includes(id));
function threadIssues(thread, platforms, media = () => null) {
  const issues = [];
  thread.forEach((reply, index) => {
    const number = index + 1;
    const text = reply.text.trim();
    const carries = media(index);
    for (const id of threadPlatforms(platforms)) {
      const add2 = (level, message) => issues.push({ platform: id, level, message });
      const limit = replyLimit(id);
      const length = captionLengthOn(id, text);
      if (length > limit) add2("error", t("Follow-up {number} is over the {limit} character limit.", { number, limit: limit.toLocaleString(intlLocale()) }));
      if (!carries) continue;
      if (!REPLY_MEDIA_PLATFORMS.includes(id)) {
        if (!length) add2("warning", t("Follow-up {number} has no words, so {network} skips it.", { number, network: socialPlatform(id).name }));
        continue;
      }
      const most = socialPlatform(id).maxVideoSeconds;
      if (carries.kind === "video" && carries.duration > most) {
        add2("error", t("Follow-up {number}'s video is over {network}'s {duration}.", { number, network: socialPlatform(id).name, duration: formatDuration(most) }));
      } else if (carries.kind === "video" && tooLarge(carries, socialPlatform(id).maxVideoBytes)) {
        add2("error", t("Follow-up {number}'s video is over {network}'s {size} MB.", { number, network: socialPlatform(id).name, size: (socialPlatform(id).maxVideoBytes ?? 0) / (1024 * 1024) }));
      }
    }
  });
  return issues;
}

// apps/web/src/lib/post-sync-core.ts
var TOO_MANY_POSTS = msg("This account has reached its limit of 100,000 posts. Delete some old posts to make room for new ones.");
var OVERLAP_MS = 2 * 6e4;
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value;
    return `{${Object.keys(record).filter((key) => record[key] !== void 0).sort().map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

// apps/web/src/lib/post-rules.ts
function postTitle(caption, fallback) {
  const line = caption.split("\n").map((part) => part.trim()).find(Boolean) ?? "";
  const title = line || fallback;
  return [...title].length > 80 ? `${[...title].slice(0, 79).join("")}\u2026` : title;
}
function latestSchedule(from = /* @__PURE__ */ new Date(), zone = timeZone()) {
  const parts = zonedParts(from, zone);
  return new Date(zonedTime(parts.year, parts.month + 2, parts.date, parts.hours, parts.minutes, zone));
}
function scheduleProblem(at, zone = timeZone(), now = Date.now()) {
  if (!at) return msg("Pick a date and a time.");
  if (at.getTime() <= now) return msg("Pick a time in the future.");
  if (at > latestSchedule(new Date(now), zone)) return msg("Posts can be scheduled up to 2 months ahead.");
  return null;
}
var CAPTION_NOTE = "One caption is stored for every platform on a post. If it is over a platform's limit, shorten it or leave that platform off.";
var PUBLISHES = new Set(PUBLISHING_PLATFORMS);
var NEEDS_FILE = /* @__PURE__ */ new Set(["tiktok", "youtube", "instagram"]);
var NOT_A_TRIAL_REEL = "Only a Reel, a post with one video, can be an Instagram trial reel. This one goes out as a normal Instagram post.";
function instagramOf(input, existing, platforms) {
  if (!platforms.includes("instagram") || !input && !existing) return void 0;
  const defaults = defaultPlatformSettings().instagram;
  const trial = input?.trialReel === void 0 ? existing?.trial ?? null : input.trialReel === "off" ? null : input.trialReel;
  return { shareToFeed: existing?.shareToFeed ?? defaults.shareToFeed, collaborators: [...existing?.collaborators ?? defaults.collaborators], trial };
}
function threadOf(input, platforms) {
  if (input === void 0) return void 0;
  const thread = input.filter((reply) => reply.text.trim()).map((reply) => {
    const wanted = reply.delayMinutes ?? 0;
    const nearest = REPLY_DELAYS.reduce((best, option) => Math.abs(option.minutes - wanted) < Math.abs(best - wanted) ? option.minutes : best, 0);
    return { id: newId(), text: reply.text.trim(), delay: nearest };
  });
  const problem = inEnglish(() => threadIssues(thread, platforms)[0]);
  if (problem) throw new DapiError("invalid-input", `${socialPlatform(problem.platform).name}: ${problem.message}`);
  return thread;
}
function definedOnly(value) {
  return Object.fromEntries(Object.entries(value ?? {}).filter(([, item]) => item !== void 0));
}
function isPlatform(id) {
  return PLATFORM_IDS2.includes(id);
}
function clock(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  const hours = Number(match?.[1]);
  const minutes = Number(match?.[2]);
  if (!match || hours > 23 || minutes > 59) throw new DapiError("invalid-input", "Time is HH:MM, 24-hour, such as 09:00.");
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}
function refuseSoon(platforms, existing = []) {
  const soon = platforms.filter((id) => !PUBLISHES.has(id) && !existing.includes(id)).map((id) => socialPlatform(id).name);
  if (soon.length) throw new DapiError("unsupported", `${soon.join(", ")} ${soon.length === 1 ? "is" : "are"} coming soon, so plan.video can't post there yet. Leave ${soon.length === 1 ? "it" : "them"} off the post.`);
}
function repeatOf(repeat, day) {
  if (!repeat) return { repeat: "", repeatEnd: "" };
  if (repeat.until && repeat.times) throw new DapiError("invalid-input", "A repeat ends on a day or after a number of posts, not both.");
  if (repeat.until && !isDateKey(repeat.until)) throw new DapiError("invalid-input", "The repeat end needs a day as YYYY-MM-DD.");
  const recurrence = repeat.unit === "weekday" ? "weekday" : everyRecurrence(repeat.every ?? 0, repeat.unit);
  if (!parseRecurrence(recurrence)) throw new DapiError("invalid-input", "Say how often it repeats, for example every 1 week.");
  const repeatEnd = repeat.until ? `on:${repeat.until}` : repeat.times ? `after:${repeat.times}` : "";
  const end = resolveRepeatEnd(repeatEnd || void 0, recurrence, day);
  if (end && end < day) throw new DapiError("invalid-input", "Pick an end on or after the first post.");
  return { repeat: recurrence, repeatEnd };
}
function cleanTags(tags) {
  const cleaned = tags.map((tag) => youtubeTag(tag)).filter((tag) => !!tag);
  if (cleaned.some((tag) => captionLength(tag) > 30)) throw new DapiError("invalid-input", "A YouTube tag can be 30 characters.");
  if (youtubeTagsLength(cleaned) > YOUTUBE_TAGS_LIMIT) {
    throw new DapiError("invalid-input", `YouTube tags are over the ${YOUTUBE_TAGS_LIMIT} character limit.`);
  }
  return cleaned;
}
function youtubeOf(input, existing, platforms, caption, media, fallbackTitle = existing?.title) {
  if (!platforms.includes("youtube")) return void 0;
  const settings = defaultPlatformSettings();
  settings.youtube.privacy = input?.privacy ?? existing?.privacy ?? "public";
  settings.youtube.madeForKids = input?.madeForKids ?? existing?.madeForKids ?? false;
  settings.youtube.tags = input?.tags ? cleanTags(input.tags) : existing?.tags ?? [];
  const title = input?.title?.trim() || fallbackTitle || postTitle(caption, "Untitled post");
  settings.youtube.title = title;
  const next = youtubePostSettings(settings, caption, { title, short: media ? youtubeFormat(media) === "short" : existing?.short === true });
  if (!(media ? youtubeFormat(media) === "short" : existing?.short === true)) delete next.short;
  return next;
}
function tiktokOf(input, existing) {
  const inbox = input?.inbox ?? existing?.inbox ?? false;
  if (inbox) {
    return {
      privacy: input?.privacy ?? existing?.privacy ?? "private",
      comments: false,
      duet: false,
      stitch: false,
      yourBrand: false,
      brandedContent: false,
      inbox: true
    };
  }
  const answered = existing && !existing.inbox ? existing : void 0;
  const privacy = input?.privacy ?? answered?.privacy;
  if (!privacy) return void 0;
  if (!answered && !input?.promotion) throw new DapiError("invalid-input", PROMOTION_QUESTION);
  const promotion = input?.promotion ? promotionFlags(input.promotion) : { yourBrand: answered?.yourBrand ?? false, brandedContent: answered?.brandedContent ?? false };
  if (promotion.brandedContent && privacy === "private") {
    throw new DapiError("invalid-input", "Branded content can't be private on TikTok. Ask the user for another privacy, or to take branded content off.");
  }
  return {
    privacy,
    comments: input?.comments ?? answered?.comments ?? false,
    duet: input?.duet ?? answered?.duet ?? false,
    stitch: input?.stitch ?? answered?.stitch ?? false,
    ...promotion
  };
}
function requireTikTok(platforms, tiktok, scheduling) {
  if (!scheduling || !platforms.includes("tiktok") || tiktok?.inbox || tiktok?.privacy) return;
  throw new DapiError(
    "invalid-input",
    "TikTok needs who can watch. Call tiktok_creator for the choices this account has, ask the user, and pass tiktok.privacy with tiktok.promotion. Or set tiktok.inbox so it goes to the TikTok app as a draft. Save with draft true if you don't know yet."
  );
}
function assertFits(input) {
  const issues = inEnglish(
    () => checkPost({
      kind: input.kind,
      platforms: input.platforms,
      caption: (id) => input.own?.[id] ?? input.caption,
      title: (id) => id === "youtube" || id === "pinterest" ? input.title : "",
      media: input.media
    })
  );
  const errors = issues.filter((issue) => issue.level === "error");
  if (errors.length > 0) {
    throw new DapiError("invalid-input", errors.map((issue) => `${socialPlatform(issue.platform).name}: ${issue.message}`).join(" "));
  }
  return issues.filter((issue) => issue.level === "warning").map((issue) => `${socialPlatform(issue.platform).name}: ${issue.message}`);
}
function platformNotes(platform) {
  const pictures = Math.min(platform.maxImages, platform.publishedImages ?? platform.maxImages);
  const parts = [
    PUBLISHES.has(platform.id) ? platform.id === "youtube" ? "plan.video can upload a video here." : platform.id === "tiktok" ? `plan.video can post here: a video, or up to ${pictures} pictures as a photo post.` : `plan.video can post here: the words, with the post's video or up to ${pictures} of its pictures.` : "Kept on the calendar. plan.video doesn't send to this platform yet."
  ];
  if (platform.title?.required) parts.push("A title is required.");
  if (!platform.kinds.includes("text")) parts.push("Needs a picture or a video.");
  if (platform.id === "tiktok") {
    parts.push(
      "Before scheduling or publishing to the profile, call tiktok_creator, ask the user who can watch and whether the post promotes something, and have them accept TikTok's terms. Or pass inbox true to finish it in TikTok."
    );
  }
  return parts.join(" ");
}
function socialSchemaView(platform) {
  return {
    caption: CAPTION_NOTE,
    platforms: SOCIAL_PLATFORMS.filter((item) => !platform || item.id === platform).map((item) => ({
      id: item.id,
      name: item.name,
      captionLimit: item.captionLimit,
      maxVideoSeconds: item.maxVideoSeconds,
      maxImages: item.maxImages,
      hashtagLimit: item.maxHashtags ?? null,
      kinds: [...item.kinds],
      publishes: PUBLISHES.has(item.id),
      media: item.kinds.includes("text") ? "optional" : "required",
      notes: platformNotes(item)
    }))
  };
}
function readChoices(value) {
  const next = {};
  if (!value || typeof value !== "object") return next;
  for (const [platform, ids] of Object.entries(value)) {
    const list = typeof ids === "string" ? [ids] : Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
    if (list.length) next[platform] = [...new Set(list)];
  }
  return next;
}
function pickAccounts(connections, platforms, requested) {
  const result = chooseAccounts(
    platforms,
    requested,
    connections.map(({ id, platform, handle }) => ({ id, platform, handle })),
    (id) => isPlatform(id) ? socialPlatform(id).name : id
  );
  if (!result.ok) throw new DapiError("invalid-input", result.message);
  return result.choices;
}
function keptAccountIds(connections, platform, ids) {
  return ids.filter((id) => connections.some((account) => account.id === id && account.platform === platform));
}
function mergeAccountChoices(connections, platforms, requested, existing) {
  if (requested && requested.length > 0) return pickAccounts(connections, platforms, requested);
  const previous = readChoices(existing);
  const missing = [];
  const keeping = [];
  const keptIds = [];
  const removed = {};
  for (const platform of platforms) {
    const named = previous[platform] ?? [];
    const kept2 = keptAccountIds(connections, platform, named);
    if (kept2.length > 0) {
      keeping.push(platform);
      keptIds.push(...kept2);
    } else if (named.length > 0) removed[platform] = named;
    else missing.push(platform);
  }
  const kept = keeping.length > 0 ? pickAccounts(connections, keeping, keptIds) : {};
  const added = missing.length > 0 ? pickAccounts(connections, missing, void 0) : {};
  return { ...kept, ...added, ...removed };
}
function removedAccountNotes(connections, platforms, choices) {
  return platforms.filter((platform) => (choices[platform]?.length ?? 0) > 0 && keptAccountIds(connections, platform, choices[platform] ?? []).length === 0).map((platform) => {
    const name = socialPlatform(platform).name;
    return `${name}: The account it named was removed, so it won't go out on ${name} until you pass accounts with a ${name} id from social_accounts.`;
  });
}
function postViewOf(post, scope, warnings = []) {
  const platforms = [];
  for (const id of post.platforms) {
    if (!isPlatform(id)) continue;
    const chosen = readChoices(post.accounts)[id] ?? [];
    const ids = chosen.length > 0 ? chosen : [""];
    for (const accountId of ids) {
      const found = scope.connections.find((account) => account.id === accountId);
      platforms.push({ platform: id, accountId, handle: found?.handle ?? "", publishes: PUBLISHES.has(id) });
    }
  }
  const deliveries = Object.entries(post.deliveries ?? {}).flatMap(([id, delivery]) => {
    if (!delivery || !isPlatform(id)) return [];
    return [{ platform: id, state: delivery.state, ...delivery.error ? { error: delivery.error } : {}, ...delivery.url ? { url: delivery.url } : {} }];
  });
  const approval = approvalOf(post);
  return {
    id: post.id,
    status: post.status,
    approval: approval ? { state: approval.state, ...approval.by ? { by: approval.by } : {}, ...approval.note ? { note: approval.note } : {} } : null,
    title: post.title,
    caption: post.description ?? "",
    day: post.day,
    time: post.allDay ? null : post.start,
    timeZone: post.timeZone || scope.timeZone,
    platforms,
    repeat: post.recurrence,
    link: post.link,
    thread: (post.thread ?? []).map((reply) => ({ text: reply.text, delayMinutes: reply.delay })),
    warnings,
    deliveries
  };
}
var AWAITING_APPROVAL = msg("This post is waiting for approval. Once it's approved it goes out at its time.");
function isApproval(value) {
  const state = value?.state;
  return state === "pending" || state === "changes" || state === "approved";
}
var awaitingApproval = (post) => isApproval(post.approval) && post.approval.state !== "approved";
var approvalOf = (post) => isApproval(post.approval) ? post.approval : void 0;
var contentOf = ({ status: _status, sendFrom: _sendFrom, deliveries: _deliveries, thumbnail: _thumbnail, timeZone: _zone, ...rest }) => stable(rest);
function approvalRules(saved, next, rules, at = (/* @__PURE__ */ new Date()).toISOString()) {
  if (next.status !== "scheduled") return next;
  if (rules.approver) return awaitingApproval(next) ? { ...next, approval: { state: "approved", via: "team", at } } : next;
  if (saved?.status === "scheduled" && contentOf(saved) === contentOf(next)) return next;
  if (!awaitingApproval(next) && !rules.membersNeedApproval) return next;
  const approval = awaitingApproval(next) ? next.approval : { state: "pending", at };
  return { ...next, status: "draft", approval, sendFrom: at };
}
var HELD_FOR_APPROVAL = "Posts in this workspace need approval first, so it waits as a draft until the owner or an admin approves it, then goes out at its time. Call ask_for_approval for the link to send them.";
function heldWarning(post, scheduling) {
  return scheduling && post.status === "draft" && awaitingApproval(post) ? [HELD_FOR_APPROVAL] : [];
}
var PRIVACY_FROM_API = {
  PUBLIC_TO_EVERYONE: "public",
  MUTUAL_FOLLOW_FRIENDS: "friends",
  FOLLOWER_OF_CREATOR: "followers",
  SELF_ONLY: "private"
};
function readTikTokCreator(data) {
  const listed = Array.isArray(data.privacy_level_options) ? data.privacy_level_options : [];
  const privacy = listed.flatMap((item) => {
    const mapped = typeof item === "string" ? PRIVACY_FROM_API[item] : void 0;
    return mapped ? [mapped] : [];
  });
  if (!privacy.length) return null;
  const max = Number(data.max_video_post_duration_sec);
  return {
    nickname: typeof data.creator_nickname === "string" && data.creator_nickname ? data.creator_nickname : "TikTok",
    username: typeof data.creator_username === "string" ? data.creator_username : "",
    avatarUrl: typeof data.creator_avatar_url === "string" ? data.creator_avatar_url : "",
    privacy,
    commentDisabled: data.comment_disabled === true,
    duetDisabled: data.duet_disabled === true,
    stitchDisabled: data.stitch_disabled === true,
    maxVideoSeconds: Number.isFinite(max) && max > 0 ? max : 10 * 60
  };
}
function tiktokCreatorView(accountId, creator) {
  return {
    accountId,
    nickname: creator.nickname,
    username: creator.username,
    privacy: creator.privacy,
    comments: !creator.commentDisabled,
    duet: !creator.duetDisabled,
    stitch: !creator.stitchDisabled,
    maxVideoSeconds: creator.maxVideoSeconds,
    consent: tiktokConsent(false),
    brandedConsent: tiktokConsent(true)
  };
}

// apps/web/src/lib/social-analytics.ts
var ANALYTICS_PLATFORMS = [
  { id: "tiktok", name: "TikTok", color: "#2fd6e6" },
  { id: "youtube", name: "YouTube", color: "#ff4d4d" },
  { id: "instagram", name: "Instagram", color: "#d65cf0" },
  { id: "facebook", name: "Facebook", color: "#4a8cff" },
  { id: "threads", name: "Threads", color: "#b8bcc6" },
  { id: "linkedin", name: "LinkedIn", color: "#70b5f9" }
];
var ANALYTICS_METRICS = [
  { id: "views", label: msg("Views") },
  { id: "likes", label: msg("Likes") },
  { id: "comments", label: msg("Comments") }
];
var INTERVALS = [
  { id: "hour", label: msg("Hourly") },
  { id: "day", label: msg("Daily") },
  { id: "week", label: msg("Weekly") },
  { id: "month", label: msg("Monthly") }
];
var [synced, setSynced] = createSignal(/* @__PURE__ */ new Map());
function withSyncedNumbers(numbers2, run) {
  const before = synced();
  setSynced(numbers2);
  try {
    return run();
  } finally {
    setSynced(before);
  }
}
function postingDayNumbers(posts2) {
  const days = /* @__PURE__ */ new Map();
  for (const post of posts2) {
    const day = dayOfKey(dayKeyOf(post.postedAt));
    const before = days.get(day);
    days.set(day, {
      views: (before?.views ?? 0) + post.views,
      likes: (before?.likes ?? 0) + post.likes,
      comments: (before?.comments ?? 0) + post.comments
    });
  }
  return days;
}
function youtubeNumbers(found) {
  const days = /* @__PURE__ */ new Map();
  for (const row of found.days ?? []) days.set(dayOfKey(row.date), { views: row.views, likes: row.likes, comments: row.comments });
  const subscribers = (found.days ?? []).flatMap((row) => row.subscribers === void 0 ? [] : [[dayOfKey(row.date), row.subscribers]]);
  return { days, posts: found.videos ?? [], ...subscribers.length ? { subscribers: new Map(subscribers) } : {} };
}
function dayOfKey(key) {
  const [year, month, day] = key.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}
var HISTORY_DAYS = 730;
var PROFILES = {
  tiktok: { views: 14200, growth: 55e-4, likeRate: 0.071, commentRate: 41e-4, weekend: 1.18, postRate: 0.45, peak: 20.5 },
  youtube: { views: 5300, growth: 38e-4, likeRate: 0.042, commentRate: 32e-4, weekend: 1.26, postRate: 0.18, peak: 18.5 },
  instagram: { views: 7700, growth: 24e-4, likeRate: 0.057, commentRate: 25e-4, weekend: 1.08, postRate: 0.34, peak: 19.5 },
  facebook: { views: 2300, growth: -18e-4, likeRate: 0.025, commentRate: 19e-4, weekend: 0.92, postRate: 0.22, peak: 13 },
  threads: { views: 3100, growth: 42e-4, likeRate: 0.048, commentRate: 62e-4, weekend: 1.02, postRate: 0.5, peak: 21 },
  linkedin: { views: 1900, growth: 31e-4, likeRate: 0.022, commentRate: 28e-4, weekend: 0.55, postRate: 0.2, peak: 9 }
};
var TITLES = [
  msg("Founder Q&A"),
  msg("Studio tour"),
  msg("Weekly tip"),
  msg("Podcast clip"),
  msg("Case study"),
  msg("On set"),
  msg("Launch teaser"),
  msg("How it works"),
  msg("Walkthrough"),
  msg("BTS reel"),
  msg("Q&A clip"),
  msg("Sunday vlog"),
  msg("Launch recap"),
  msg("Two-minute edit"),
  msg("Before and after"),
  msg("Day in the studio"),
  msg("Five hooks that work"),
  msg("Client shoot"),
  msg("What we use to film"),
  msg("Captions, start to finish")
];
var COVERS = ["stream-clip", "surf", "sunset", "vlogger", "wave", "ride", "golden", "shore"].map((name) => `/site/${name}.webp`);
var HOUR_MS = 36e5;
var DAY_MS = 864e5;
function dayNumber(date) {
  const parts = zonedParts(date);
  return Math.floor(Date.UTC(parts.year, parts.month, parts.date) / DAY_MS);
}
function dayKeyOf(time) {
  return new Date(dayNumber(new Date(time)) * DAY_MS).toISOString().slice(0, 10);
}
function startOf(time, interval) {
  const parts = zonedParts(time);
  if (interval === "hour") return Math.floor(time / 1e3) * 1e3 - (parts.minutes * 60 + parts.seconds) * 1e3;
  if (interval === "day") return zonedTime(parts.year, parts.month, parts.date);
  if (interval === "week") return zonedTime(parts.year, parts.month, parts.date - (parts.weekday + 6) % 7);
  return zonedTime(parts.year, parts.month, 1);
}
function advance(time, interval) {
  if (interval === "hour") return startOf(time + HOUR_MS, "hour");
  const parts = zonedParts(time);
  if (interval === "day") return zonedTime(parts.year, parts.month, parts.date + 1);
  if (interval === "week") return zonedTime(parts.year, parts.month, parts.date + 7);
  return zonedTime(parts.year, parts.month + 1, 1);
}
function bucketsFor(span, interval) {
  const list = [];
  for (let cursor = startOf(span.start, interval); cursor < span.end; cursor = advance(cursor, interval)) {
    list.push({ start: Math.max(cursor, span.start), end: Math.min(advance(cursor, interval), span.end) });
  }
  return list;
}
function noise(...parts) {
  let hash = 2166136261;
  for (const char of parts.join(":")) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 2246822507);
  hash ^= hash >>> 13;
  return (hash >>> 0) / 4294967296;
}
function burst(seed, day) {
  return noise(seed, day, "burst") < 0.07 ? 1.4 + noise(seed, day, "size") * 2.4 : 0;
}
function trend(profile, day, today) {
  return Math.exp(profile.growth * 180 * Math.tanh((day - today) / 180));
}
function bell(value, center, width) {
  return Math.exp(-((value - center) ** 2) / (2 * width * width));
}
var ZERO = { views: 0, likes: 0, comments: 0 };
var fromNetwork = (source) => !!source.account && !source.sample;
var dayCache = /* @__PURE__ */ new Map();
var hourCache = /* @__PURE__ */ new Map();
function dayStats(source, day, today) {
  if (fromNetwork(source)) return synced().get(source.key)?.days.get(day) ?? ZERO;
  if (day < today - HISTORY_DAYS || day > today) return ZERO;
  const key = `${source.key}:${day}:${today}`;
  const cached = dayCache.get(key);
  if (cached) return cached;
  const seed = source.key;
  const profile = PROFILES[source.platform];
  const weekday = (new Date(day * DAY_MS).getUTCDay() + 6) % 7;
  const lift = 1 + burst(seed, day) + 0.45 * burst(seed, day - 1) + 0.15 * burst(seed, day - 2);
  const views = profile.views * trend(profile, day, today) * lift * (weekday >= 5 ? profile.weekend : 1) * (0.84 + 0.32 * noise(seed, day, "views"));
  const stats = {
    views,
    likes: views * profile.likeRate * (0.85 + 0.3 * noise(seed, day, "likes")),
    comments: views * profile.commentRate * (0.7 + 0.6 * noise(seed, day, "comments"))
  };
  dayCache.set(key, stats);
  return stats;
}
function hourShares(source, day) {
  const key = `${source.key}:${day}`;
  const cached = hourCache.get(key);
  if (cached) return cached;
  const profile = PROFILES[source.platform];
  const weekend = (new Date(day * DAY_MS).getUTCDay() + 6) % 7 >= 5;
  const peak = profile.peak + (weekend ? 1 : 0);
  const raw = Array.from(
    { length: 24 },
    (_, hour) => (bell(hour, peak, 2.4) + 0.5 * bell(hour, 12.5, 1.3) + 0.2 * bell(hour, 8, 1.4) + 0.04) * (0.7 + 0.6 * noise(source.key, day, hour, "hour"))
  );
  const total = raw.reduce((sum2, value) => sum2 + value, 0);
  const shares = raw.map((value) => value / total);
  hourCache.set(key, shares);
  return shares;
}
function add(total, row, share = 1) {
  return {
    views: total.views + row.views * share,
    likes: total.likes + row.likes * share,
    comments: total.comments + row.comments * share
  };
}
function round(row) {
  return { views: Math.round(row.views), likes: Math.round(row.likes), comments: Math.round(row.comments) };
}
function spanTotals(source, span, today) {
  let total = ZERO;
  let cursor = span.start;
  while (cursor < span.end) {
    const date = new Date(cursor);
    const parts = zonedParts(date);
    const dayStart = zonedTime(parts.year, parts.month, parts.date);
    const dayEnd = zonedTime(parts.year, parts.month, parts.date + 1);
    const stop = Math.min(span.end, dayEnd);
    const day = dayNumber(date);
    const stats = dayStats(source, day, today);
    if (cursor === dayStart && stop === dayEnd) {
      total = add(total, stats);
    } else if (fromNetwork(source)) {
      if (cursor === dayStart) total = add(total, stats);
    } else if (stats.views) {
      const shares = hourShares(source, day);
      let share = 0;
      for (let hour = 0; hour < 24; hour++) {
        const from = zonedTime(parts.year, parts.month, parts.date, hour);
        const overlap = Math.min(stop, from + HOUR_MS) - Math.max(cursor, from);
        if (overlap > 0) share += shares[hour] * (overlap / HOUR_MS);
      }
      total = add(total, stats, share);
    }
    cursor = stop;
  }
  return total;
}
function sum(rows) {
  return rows.reduce((total, row) => ({
    views: total.views + row.views,
    likes: total.likes + row.likes,
    comments: total.comments + row.comments
  }), ZERO);
}
function posts(sources, span, today) {
  const list = [];
  const first = dayNumber(new Date(span.start));
  const last = dayNumber(new Date(span.end - 1));
  for (const source of sources) {
    const { platform, key: seed } = source;
    if (fromNetwork(source)) {
      for (const post of synced().get(seed)?.posts ?? []) {
        if (post.postedAt < span.start || post.postedAt >= span.end) continue;
        list.push({ ...post, id: `${seed}-${post.id}`, networkId: post.id, platform, source: seed, handle: source.handle });
      }
      continue;
    }
    const profile = PROFILES[platform];
    for (let day = Math.max(first, today - HISTORY_DAYS); day <= Math.min(last, today); day++) {
      if (noise(seed, day, "post") >= profile.postRate) continue;
      const [year, month, date] = new Date(day * DAY_MS).toISOString().slice(0, 10).split("-").map(Number);
      const postedAt2 = zonedTime(year, month - 1, date, 9 + Math.floor(noise(seed, day, "at") * 13), 0);
      if (postedAt2 < span.start || postedAt2 >= span.end) continue;
      const reach = 0.35 + 3.2 * noise(seed, day, "reach") ** 3 + burst(seed, day);
      const views = Math.round(profile.views * reach * trend(profile, day, today));
      list.push({
        id: `${seed}-${day}`,
        title: t(TITLES[Math.floor(noise(seed, day, "title") * TITLES.length)]),
        cover: COVERS[Math.floor(noise(seed, day, "cover") * COVERS.length)],
        platform,
        source: source.key,
        handle: source.handle,
        postedAt: postedAt2,
        views,
        likes: Math.round(views * profile.likeRate * (0.75 + 0.5 * noise(seed, day, "post-likes"))),
        comments: Math.round(views * profile.commentRate * (0.6 + 0.9 * noise(seed, day, "post-comments")))
      });
    }
  }
  return list;
}
function reportsNumbers(account) {
  const { platform } = account;
  if (platform === "linkedin") return !!account.linkedin?.organizationId;
  return (platform === "youtube" || platform === "tiktok" || platform === "instagram" || platform === "facebook" || platform === "threads") && !!account[platform];
}
function analyticsSources(accounts, { sample = false } = {}) {
  return ANALYTICS_PLATFORMS.flatMap(
    ({ id: platform }) => accounts.filter((account) => account.platform === platform && (sample || reportsNumbers(account))).map((account) => ({ key: `${platform}:${account.id}`, platform, account: account.id, handle: account.handle, ...sample ? { sample } : {} }))
  );
}
function analyticsReport(span, interval, sources, now = Date.now()) {
  const today = dayNumber(new Date(now));
  const clipped = { start: span.start, end: Math.max(span.start + 6e4, Math.min(span.end, now)) };
  const buckets = bucketsFor(clipped, interval);
  const length = clipped.end - clipped.start;
  const series = {};
  const previous = {};
  const whole2 = {};
  for (const source of sources) {
    series[source.key] = buckets.map((bucket) => round(spanTotals(source, bucket, today)));
    whole2[source.key] = round(spanTotals(source, clipped, today));
    previous[source.key] = round(spanTotals(source, { start: clipped.start - length, end: clipped.start }, today));
  }
  const last = buckets.at(-1);
  const live = !!last && span.end >= now - 6e4 && last.end < advance(startOf(last.start, interval), interval);
  const sample = sources.some((source) => !synced().has(source.key));
  return { sample, interval, buckets, live, series, totals: whole2, previous, posts: posts(sources, clipped, today) };
}
function daySubscribers(source, day, today) {
  if (fromNetwork(source)) return synced().get(source.key)?.subscribers?.get(day) ?? 0;
  return Math.round(dayStats(source, day, today).views * 4e-3 * (0.5 + noise(source.key, day, "subscribers")));
}
function subscribersIn(buckets, sources, now = Date.now()) {
  const telling = sources.filter((source) => fromNetwork(source) ? synced().get(source.key)?.subscribers : source.platform === "youtube");
  if (!telling.length) return null;
  const today = dayNumber(new Date(now));
  return buckets.map((bucket) => {
    let total = 0;
    for (let day = dayNumber(new Date(bucket.start)); day <= dayNumber(new Date(bucket.end - 1)); day++) {
      for (const source of telling) total += daySubscribers(source, day, today);
    }
    return total;
  });
}
function totals(rows) {
  return sum(rows);
}
function engagement(row) {
  return row.views ? (row.likes + row.comments) / row.views : 0;
}
var compact = localized((locale) => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }), "en");
var whole = localized((locale) => new Intl.NumberFormat(locale), "en");
var signed = localized((locale) => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1, signDisplay: "exceptZero" }), "en");

// apps/web/src/lib/analytics-audience.ts
var FOUND_LABELS = {
  search: msg("YouTube search"),
  shorts: msg("Shorts feed"),
  home: msg("Home and subscriptions"),
  suggested: msg("Suggested videos"),
  channel: msg("Channel page"),
  sites: msg("Other websites"),
  playlists: msg("Playlists"),
  notifications: msg("Notifications"),
  ads: msg("Ads"),
  other: msg("Other")
};
var FOUND_BY = {
  YT_SEARCH: "search",
  SHORTS: "shorts",
  SUBSCRIBER: "home",
  RELATED_VIDEO: "suggested",
  END_SCREEN: "suggested",
  ANNOTATION: "suggested",
  SHORTS_CONTENT_LINKS: "suggested",
  YT_CHANNEL: "channel",
  EXT_URL: "sites",
  NO_LINK_EMBEDDED: "sites",
  PLAYLIST: "playlists",
  NOTIFICATION: "notifications",
  ADVERTISING: "ads"
};
function summed(rows) {
  const sums = /* @__PURE__ */ new Map();
  for (const [key, views] of rows) sums.set(key, (sums.get(key) ?? 0) + views);
  return [...sums].sort(([, a], [, b]) => b - a);
}
function foundBy(found) {
  return summed(found.flatMap((item) => item.sources.map((row) => [FOUND_BY[row.type] ?? "other", row.views]))).map(([id, views]) => ({ id, views })).sort((a, b) => Number(a.id === "other") - Number(b.id === "other"));
}
function searchedFor(found) {
  return summed(found.flatMap((item) => item.searches.map((row) => [row.words.toLowerCase(), row.views]))).map(([words, views]) => ({ words, views }));
}

// apps/web/src/lib/posting-times.ts
var WEEKDAY_NAMES2 = [msg("Monday"), msg("Tuesday"), msg("Wednesday"), msg("Thursday"), msg("Friday"), msg("Saturday"), msg("Sunday")];
var WEEKDAY_SHORT = [msg("Mon"), msg("Tue"), msg("Wed"), msg("Thu"), msg("Fri"), msg("Sat"), msg("Sun")];
var ENOUGH_POSTS = 5;
var ENOUGH_VIEWS = 100;
function tellsTimes(posts2) {
  return posts2.length >= ENOUGH_POSTS && totals(posts2).views >= ENOUGH_VIEWS;
}
function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function slotStats(posts2) {
  if (!posts2.length) return { posts: 0, medianViews: 0, averageViews: 0, engagement: 0 };
  const sum2 = totals(posts2);
  return {
    posts: posts2.length,
    medianViews: Math.round(median(posts2.map((post) => post.views))),
    averageViews: Math.round(sum2.views / posts2.length),
    engagement: engagement(sum2)
  };
}
function postedAt(post) {
  const parts = zonedParts(post.postedAt);
  return { day: (parts.weekday + 6) % 7, hour: parts.hours };
}
function postingTimes(posts2) {
  const placed = posts2.map((post) => ({ post, ...postedAt(post) }));
  const weekdays = Array.from({ length: 7 }, (_, day) => ({ day, ...slotStats(placed.filter((row) => row.day === day).map((row) => row.post)) }));
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, ...slotStats(placed.filter((row) => row.hour === hour).map((row) => row.post)) }));
  const byPair = /* @__PURE__ */ new Map();
  for (const row of placed) {
    const key = `${row.day}:${row.hour}`;
    byPair.set(key, [...byPair.get(key) ?? [], row.post]);
  }
  const slots = [...byPair.entries()].map(([key, list]) => {
    const [day, hour] = key.split(":").map(Number);
    return { day, hour, ...slotStats(list) };
  }).sort((a, b) => Number(b.posts > 1) - Number(a.posts > 1) || b.medianViews - a.medianViews || b.posts - a.posts);
  return { posts: posts2.length, weekdays, hours, slots };
}

// apps/web/src/lib/analytics-answer.ts
var WEEKDAYS2 = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
var TOP_POSTS = 8;
var ENOUGH_POSTS2 = 10;
var pad2 = (value) => String(value).padStart(2, "0");
var platformName = (id) => PLATFORM_IDS2.includes(id) ? socialPlatform(id).name : id;
var shown = (slot) => ({
  posts: slot.posts,
  medianViews: slot.medianViews,
  averageViews: slot.averageViews,
  engagement: Math.round(slot.engagement * 1e4) / 1e4
});
var numbers = (row) => ({ views: row?.views ?? 0, likes: row?.likes ?? 0, comments: row?.comments ?? 0 });
function analyticsAccounts(args, accounts) {
  const picked = accounts.filter((account) => (!args.platform || account.platform === args.platform) && (!args.account || account.id === args.account));
  if (args.account && !picked.length) throw new DapiError("not-found", "No connected account has that id. Call social_accounts for the ids.");
  return picked;
}
function analyticsSpan(args, now = Date.now()) {
  const today = zonedParts(now);
  return { start: zonedTime(today.year, today.month, today.date - ((args.days ?? 90) - 1)), end: now };
}
function analyticsAnswer(args, accounts, stateOf, foundOf, now = Date.now()) {
  const span = analyticsSpan(args, now);
  const sources = analyticsSources(accounts);
  const report = analyticsReport(span, "month", sources, now);
  const posts2 = report.posts;
  const times = postingTimes(posts2);
  const audience = (source) => {
    const found = foundOf(source.key);
    const joined = subscribersIn(report.buckets, [source], now);
    return {
      ...joined ? { newSubscribers: joined.reduce((sum2, value) => sum2 + value, 0) } : {},
      ...found?.sources.length ? { foundBy: foundBy([found]).map((row) => ({ from: FOUND_LABELS[row.id], views: row.views })) } : {},
      ...found?.searches.length ? { searches: searchedFor([found]) } : {}
    };
  };
  const stamp = (time) => {
    const parts = zonedParts(time);
    return `${dayKeyOf(time)} ${pad2(parts.hours)}:${pad2(parts.minutes)}, ${WEEKDAYS2[parts.weekday]}`;
  };
  let note;
  if (!sources.length) {
    note = "No connected account sends its numbers. plan.video reads TikTok, YouTube, Instagram, Facebook Pages, Threads and LinkedIn Pages: they can connect one in Connections.";
  } else if (posts2.length < ENOUGH_POSTS2) {
    note = `Only ${posts2.length} ${posts2.length === 1 ? "post" : "posts"} went out in these days: too few to tell which days or hours do best. Look further back with days, or say so.`;
  } else if (!tellsTimes(posts2)) {
    note = "These posts drew too few views to tell which days or hours do best. Say so rather than name one.";
  }
  return {
    timeZone: timeZone(),
    from: dayKeyOf(span.start),
    to: dayKeyOf(now),
    accounts: sources.map((source) => ({
      platform: source.platform,
      accountId: source.account ?? "",
      handle: source.handle ?? "",
      state: stateOf(source.key) ?? "ready",
      totals: numbers(report.totals[source.key]),
      previous: numbers(report.previous[source.key]),
      posts: posts2.filter((post) => post.source === source.key).length,
      ...audience(source)
    })),
    noNumbers: accounts.filter((account) => !reportsNumbers(account)).map((account) => `${platformName(account.platform)} @${account.handle}`),
    // Monday first, as the calendar has it.
    byWeekday: times.weekdays.filter((slot) => slot.posts).map((slot) => ({ weekday: WEEKDAY_NAMES2[slot.day], ...shown(slot) })),
    byHour: times.hours.filter((slot) => slot.posts).map((slot) => ({ hour: `${pad2(slot.hour)}:00`, ...shown(slot) })),
    topPosts: [...posts2].sort((a, b) => b.views - a.views).slice(0, TOP_POSTS).map((post) => ({
      title: post.title,
      platform: post.platform,
      handle: post.handle ?? "",
      postedAt: stamp(post.postedAt),
      views: post.views,
      likes: post.likes,
      comments: post.comments
    })),
    ...note ? { note } : {}
  };
}

// apps/web/src/dapi/server/analytics.ts
var META = /* @__PURE__ */ new Set(["instagram", "facebook", "threads"]);
var FAILED = "Couldn't load its numbers. Try again later.";
var isoDay = (time) => new Date(time).toISOString().slice(0, 10);
var numbersAccount = (account) => ({
  id: account.id,
  handle: account.handle,
  platform: account.platform,
  ...account.ready ? { [account.platform]: account.platform === "linkedin" ? account.page ? { organizationId: "page" } : {} : {} } : {}
});
async function load(reads, scope, account, days, now) {
  const connectionId = account.id;
  if (!account.ready) return null;
  if (account.platform === "youtube") {
    const [youtube, counted] = await Promise.all([
      reads.network(scope, "youtube/analytics", { connectionId, startDate: isoDay(now - HISTORY_DAYS * DAY_MS), endDate: isoDay(now) }),
      // The numbers are worth having without it.
      reads.network(scope, "youtube/analytics", { connectionId, ...days, counted: true }).catch(() => void 0)
    ]);
    return { youtube, found: { sources: counted?.sources ?? [], searches: counted?.searches ?? [] } };
  }
  if (account.platform === "tiktok") {
    if (!account.scope.split(/[,\s]+/).includes("video.list")) throw new Error("Disconnect TikTok in Connections and connect it again, so plan.video can read its numbers.");
    const found = await reads.network(scope, "tiktok/videos", { connectionId });
    return { posts: found.videos ?? [], perPost: false };
  }
  if (META.has(account.platform) || account.platform === "linkedin" && account.page) {
    const found = await reads.network(scope, `${account.platform}/analytics`, { connectionId });
    return { posts: (found.videos ?? []).filter((post) => post.postedAt > 0), followers: found.followers ?? null, perPost: true };
  }
  return null;
}
async function readAnalytics(reads, scope, args, now) {
  const accounts = analyticsAccounts(args, scope.connections.map(numbersAccount));
  const answers = /* @__PURE__ */ new Map();
  const states = /* @__PURE__ */ new Map();
  const days = inTimeZone(scope.timeZone, () => {
    const span = analyticsSpan(args, now);
    return { startDate: dayKeyOf(span.start), endDate: dayKeyOf(span.end) };
  });
  await Promise.all(
    accounts.map(async (account) => {
      const key = `${account.platform}:${account.id}`;
      try {
        const found = await load(reads, scope, scope.connections.find((item) => item.id === account.id), days, now);
        if (found) answers.set(key, found);
      } catch (error) {
        states.set(key, error instanceof Error && error.message ? error.message : FAILED);
      }
    })
  );
  return inTimeZone(scope.timeZone, () => {
    const numbers2 = /* @__PURE__ */ new Map();
    for (const [key, found] of answers) {
      numbers2.set(
        key,
        "youtube" in found ? youtubeNumbers(found.youtube) : { days: postingDayNumbers(found.posts), posts: found.posts, ...found.perPost ? { followers: found.followers ?? null } : {} }
      );
    }
    const foundOf = (key) => {
      const answer = answers.get(key);
      return answer && "youtube" in answer ? answer.found : void 0;
    };
    return withSyncedNumbers(numbers2, () => analyticsAnswer(args, accounts, (key) => states.get(key), foundOf, now));
  });
}

// apps/web/src/lib/vod-rules.ts
var FIND_GAMES = false;
var WORTH_HEARING_ON = 5 * 60;
var LONGEST_PART = 12 * 3600 - 60;
var UNVERIFIED_LONGEST = 15 * 60;
var YOUTUBE_VERIFY_URL = "https://www.youtube.com/verify";
var factsOfBroadcast = (stream) => ({
  title: stream.title,
  createdAt: stream.createdAt,
  expiresAt: stream.expiresAt,
  game: stream.game,
  ...stream.live ? {} : { seconds: stream.seconds, thumb: stream.thumb }
});
function secondsOf(text) {
  const parts = text.trim().split(":");
  if (!parts.length || parts.length > 3 || parts.some((part) => !/^\d{1,4}$/.test(part))) return null;
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}
function fillTemplate(template, facts) {
  return template.replace(/\{(title|game|date|part|channel)\}/g, (_whole, name) => facts[name] ?? "").replace(/[ \t]+/g, " ").replace(/\s*[-–—|·]\s*$/u, "").replace(/^\s*[-–—|·]\s*/u, "").trim();
}
function youtubeTitle(text) {
  return text.replace(/[<>]/g, "").trim().slice(0, 100);
}

// apps/web/src/dapi/vods.ts
function twitchAt(vod, at) {
  const s = Math.max(0, Math.floor(at));
  return `https://www.twitch.tv/videos/${vod}?t=${Math.floor(s / 3600)}h${Math.floor(s % 3600 / 60)}m${s % 60}s`;
}
var HEARING_PACE = 25 / 600;
var FINDING_SECONDS = 90;
var SENDABLE = ["suggested", "dismissed", "failed"];
var DEFAULTS = { title: "{title} | {part}", description: "", privacy: "public" };
function hms(seconds) {
  const whole2 = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole2 / 3600)}:${String(Math.floor(whole2 % 3600 / 60)).padStart(2, "0")}:${String(whole2 % 60).padStart(2, "0")}`;
}
function secondsIn(value, name, round2 = Math.round) {
  if (value === void 0) return void 0;
  const seconds = typeof value === "number" ? value : secondsOf(value);
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) throw new DapiError("invalid-input", `${name} is h:mm:ss or seconds, such as 1:02:03 or 3723.`);
  return round2(seconds);
}
var WORDS_SPAN = 600;
var loginOf = (text) => text.trim().toLowerCase().replace(/^@/, "").replace(/^https?:\/\/(www\.)?twitch\.tv\//, "").split(/[/?#]/)[0];
var partView = (part) => ({
  id: part.id,
  stream: part.vod,
  start: hms(part.start_s),
  end: hms(part.end_s),
  label: part.label,
  state: part.state,
  ...part.state === "failed" && part.error ? { error: part.error } : {}
});
var momentView = (vod) => (moment) => ({
  id: moment.id,
  watch: twitchAt(vod, moment.start_s),
  start: hms(moment.start_s),
  end: hms(moment.end_s),
  minutes: Math.round((moment.end_s - moment.start_s) / 6) / 10,
  title: moment.title,
  reason: moment.reason,
  asked: moment.asked,
  kind: moment.kind === "game" ? "game" : "moment",
  result: moment.kind === "game" ? moment.result ?? null : null
});
var STILL_LIVE = "It's still live, so it's heard as far as it has got. The rest can be heard later, at no extra cost.";
var hearingOf = (row) => !row ? "not heard" : row.state === "ready" ? "ready" : row.state === "failed" ? "failed" : "listening";
var streamsLeft = (studio, also) => Math.max(0, studio.allowance - studio.counted.length - (also && !studio.counted.includes(also) ? 1 : 0));
function noChannels(studio) {
  if (!studio.channels.length) throw new DapiError("not-found", "No Twitch channel is set up in VOD Studio yet. Ask the user to add one in plan.video's VOD Studio.");
}
async function locate(backend, studio, vod) {
  noChannels(studio);
  const id = vod.trim().replace(/^v/, "");
  if (!/^\d{1,15}$/.test(id)) throw new DapiError("invalid-input", "Pass a stream id from vod_streams, such as 2345678901.");
  const saved = studio.streams.find((row) => row.vod === id) ?? studio.parts.find((part) => part.vod === id);
  const savedChannel = saved && studio.channels.find((channel) => channel.id === saved.channel_id);
  for (const channel of savedChannel ? [savedChannel] : studio.channels) {
    const broadcast = await backend.broadcasts(channel.twitch_login).then(
      (list) => list.find((stream) => stream.id === id),
      () => void 0
    );
    if (broadcast) return { channel, vod: id, facts: factsOfBroadcast(broadcast), seconds: broadcast.seconds, live: broadcast.live };
    if (savedChannel && saved) {
      const facts = "stream" in saved ? saved.stream : {};
      const seconds = "seconds" in saved && typeof saved.seconds === "number" ? saved.seconds : facts.seconds ?? 0;
      return { channel, vod: id, facts, seconds, live: false };
    }
  }
  throw new DapiError("not-found", "That stream isn't among the latest streams of the channels in VOD Studio. List them with vod_streams.");
}
function createVodTools(backend) {
  return {
    async streams(args) {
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
            let note;
            const broadcasts = await backend.broadcasts(channel.twitch_login).catch((error) => {
              note = `Its streams couldn't be read from Twitch: ${error.message}`;
              return [];
            });
            return {
              id: channel.id,
              twitch: channel.twitch_login,
              name: channel.twitch_name || channel.twitch_login,
              automatic: channel.automatic,
              youtube: channel.settings.account ?? null,
              ...note ? { note } : {},
              streams: broadcasts.slice(0, limit).map((stream) => ({
                id: stream.id,
                title: stream.title,
                game: stream.game,
                date: stream.createdAt,
                length: hms(stream.seconds),
                live: stream.live,
                views: typeof stream.views === "number" ? stream.views : null,
                counted: studio.counted.includes(stream.id),
                moments: hearingOf(studio.streams.find((row) => row.channel_id === channel.id && row.vod === stream.id)),
                parts: studio.parts.filter((part) => part.channel_id === channel.id && part.vod === stream.id && part.state !== "dismissed").sort((a, b) => a.start_s - b.start_s).map(partView)
              }))
            };
          })
        )
      };
    },
    async moments(args) {
      const studio = await backend.studio();
      const { channel, vod, facts, seconds, live } = await locate(backend, studio, args.stream);
      const stream = {
        id: vod,
        title: facts.title ?? "",
        channel: channel.twitch_login,
        length: hms(seconds),
        open: `${backend.site}/dashboard?${new URLSearchParams({ dashboard: "vods", channel: channel.id, stream: vod })}`
      };
      const row = studio.streams.find((found2) => found2.channel_id === channel.id && found2.vod === vod);
      const question = args.ask?.replace(/\s+/g, " ").trim() ?? "";
      const askLater = question ? " Then ask again." : "";
      if (!row || row.state === "failed") {
        const cost = studio.counted.includes(vod) ? "It's already counted, so it costs nothing more." : studio.ever ? "It uses Free's one stream to try." : `It uses one of this month's streams: ${streamsLeft(studio)} of ${studio.allowance} are left.`;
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
          note: `Hearing it takes about ${minutes} minutes. Call vod_moments again then.${askLater} ${studio.counted.includes(vod) ? "It was already counted." : studio.ever ? "That used Free's one stream to try." : `That used one of this month's streams: ${streamsLeft(studio, vod)} are left.`}${live ? ` ${STILL_LIVE}` : ""}`
        };
      }
      const found = studio.moments.filter((moment) => moment.stream_id === row.id && !moment.dismissed && (FIND_GAMES || moment.kind !== "game"));
      const views = (moments) => [...moments].sort((a, b) => a.start_s - b.start_s).map(momentView(vod));
      const talkStarts = row.starts_s === null ? null : hms(row.starts_s);
      if (row.state !== "ready") {
        const left = row.state === "finding" ? FINDING_SECONDS : (row.seconds - row.heard_s) * HEARING_PACE + FINDING_SECONDS;
        return {
          stream,
          status: "listening",
          heard: `${hms(row.heard_s)} of ${hms(row.seconds)}`,
          talkStarts,
          moments: views(found),
          note: `About ${Math.max(1, Math.round(left / 60))} minutes left. Call vod_moments again then.${askLater}`
        };
      }
      const goesOn = seconds - row.seconds >= WORTH_HEARING_ON;
      const refused = goesOn && args.listen ? await backend.hear(channel.id, vod, facts, seconds).then(() => "", (error) => error instanceof Error ? error.message : String(error)) : "";
      if (goesOn && args.listen && !refused) {
        const minutes = Math.max(1, Math.round(((seconds - row.seconds) * HEARING_PACE + FINDING_SECONDS) / 60));
        return {
          stream,
          status: "listening",
          heard: `${hms(row.seconds)} of ${hms(seconds)}`,
          talkStarts,
          moments: views(found),
          note: `Hearing the rest takes about ${minutes} minutes and costs nothing more. Call vod_moments again then, without listen.${askLater}`
        };
      }
      const asked = question ? await backend.ask(row.id, question) : [];
      const kept = new Map(found.map((moment) => [moment.id, moment]));
      const notes = [
        question && !asked.length && "Nothing like that came up in this stream.",
        row.error && `The rest of the stream couldn't be heard: ${row.error}`,
        goesOn && `It's heard up to ${hms(row.seconds)} of ${hms(seconds)}${live ? " so far" : ""}. ${refused || "Pass listen true to hear the rest, which costs nothing more."}`
      ].filter(Boolean);
      for (const moment of asked) kept.set(moment.id, moment);
      return {
        stream,
        status: "ready",
        talkStarts,
        moments: views([...kept.values()]),
        ...notes.length ? { note: notes.join(" ") } : {}
      };
    },
    async words(args) {
      const studio = await backend.studio();
      const { channel, vod } = await locate(backend, studio, args.stream);
      const row = studio.streams.find((found) => found.channel_id === channel.id && found.vod === vod);
      const find = args.find?.replace(/\s+/g, " ").trim() ?? "";
      const from = secondsIn(args.from, "from", (seconds) => seconds);
      const to = secondsIn(args.to, "to", (seconds) => seconds);
      if (!find && (from === void 0 || to === void 0)) throw new DapiError("invalid-input", "Pass find, or from and to.");
      if (!find && to <= from) throw new DapiError("invalid-input", "to has to come after from.");
      if (!find && to - from > WORDS_SPAN) throw new DapiError("invalid-input", "Read up to 10 minutes of words at a time.");
      if (!row || row.state !== "ready") {
        const note = !row ? "It hasn't been heard yet, so its words aren't known. Hear it with vod_moments and listen true." : row.state === "failed" ? "Hearing it failed. vod_moments with listen true tries again." : "It's still being heard. Call vod_moments to see how it's going, then try again.";
        return { stream: vod, status: hearingOf(row), note };
      }
      if (find) {
        const found = await backend.findWords(row.id, find);
        return {
          stream: vod,
          status: "ready",
          matches: found.matches.map((match) => ({ at: hms(match.start), start: match.start, end: match.end, before: match.before, said: match.said, after: match.after, watch: twitchAt(vod, match.start) })),
          more: found.more,
          ...found.matches.length ? {} : { note: "Nobody says that in this stream. Try fewer or other words." }
        };
      }
      return { stream: vod, status: "ready", words: await backend.wordsIn(row.id, from, to) };
    },
    async savePart(args) {
      const studio = await backend.studio();
      const { channel, vod, facts, seconds, live } = await locate(backend, studio, args.stream);
      const moment = args.moment ? studio.moments.find((found) => found.id === args.moment) : void 0;
      if (args.moment && (!moment || !studio.streams.some((row) => row.id === moment.stream_id && row.vod === vod))) {
        throw new DapiError("not-found", "That moment isn't in this stream. List its moments with vod_moments.");
      }
      const existing = args.part ? studio.parts.find((part) => part.id === args.part) : void 0;
      if (args.part) {
        if (!existing || existing.vod !== vod || existing.channel_id !== channel.id) throw new DapiError("not-found", "That part isn't in this stream. List its parts with vod_streams.");
        if (!SENDABLE.includes(existing.state)) throw new DapiError("invalid-input", "That part is already on its way, so it can't be moved.");
      }
      const start = secondsIn(args.start, "start", Math.floor) ?? moment?.start_s ?? existing?.start_s;
      const end = secondsIn(args.end, "end", Math.ceil) ?? moment?.end_s ?? existing?.end_s;
      if (start === void 0 || end === void 0) throw new DapiError("invalid-input", "Pass a moment, or a start and an end.");
      if (end <= start) throw new DapiError("invalid-input", "The end has to come after the start.");
      if (seconds && end > Math.round(seconds)) throw new DapiError("invalid-input", live ? `The stream is live and ${hms(seconds)} in so far, so a part ends by then.` : `The stream is ${hms(seconds)} long, so a part ends by then.`);
      if (end - start > LONGEST_PART) throw new DapiError("invalid-input", "YouTube takes videos up to 12 hours long. Make it shorter, or two parts.");
      const label = (args.label ?? moment?.title ?? existing?.label ?? "").trim().slice(0, 100);
      const id = await backend.savePart(channel.id, vod, facts, { id: existing?.id, start, end, label });
      return { part: partView({ id, vod, start_s: start, end_s: end, label, state: existing?.state === "dismissed" ? "suggested" : existing?.state ?? "suggested", error: null }), length: hms(end - start) };
    },
    async publishPart(args) {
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
      const description = (args.description ?? fillTemplate(settings.description, facts)).slice(0, 5e3);
      const privacy = args.privacy ?? settings.privacy;
      const ready = studio.youtube.filter((account2) => account2.ready);
      const named = args.account ?? (settings.account && ready.some((account2) => account2.id === settings.account) ? settings.account : ready.length === 1 ? ready[0].id : void 0);
      const account = named ? studio.youtube.find((found) => found.id === named) : void 0;
      if (!ready.length) throw new DapiError("not-found", "No YouTube channel is connected in this workspace. Ask the user to connect one in plan.video's Connections.");
      if (!account) throw new DapiError("invalid-input", `Pass account, one of: ${ready.map((found) => `${found.id} (${found.handle})`).join(", ")}.`);
      if (!account.ready) throw new DapiError("invalid-input", `${account.handle} needs connecting again in plan.video's Connections before videos can go to it.`);
      let unverified;
      if (part.end_s - part.start_s > UNVERIFIED_LONGEST) {
        const long = await backend.longUploads(account.id).catch(() => "unknown");
        if (long === "eligible") {
          unverified = `YouTube says ${account.handle} isn't verified for videos over 15 minutes, which it sometimes still says after verifying. If it really isn't, YouTube turns the video down: ask the user to check Feature eligibility in YouTube Studio, or verify at ${YOUTUBE_VERIFY_URL}.`;
        }
        if (long === "disallowed") throw new DapiError("unsupported", `YouTube doesn't let ${account.handle} post videos over 15 minutes. Make the part 15 minutes or shorter.`);
      }
      if (args.day === void 0 !== (args.time === void 0)) throw new DapiError("invalid-input", "Pass a day and a time together, or neither to send it once it's cut.");
      let at = null;
      if (args.day !== void 0 && args.time !== void 0) {
        if (!isDateKey(args.day)) throw new DapiError("invalid-input", "Day is YYYY-MM-DD.");
        const time = clock(args.time);
        const problem = inEnglish(() => scheduleProblem(momentOf(args.day, time, studio.timeZone), studio.timeZone, backend.now()));
        if (problem) throw new DapiError("invalid-input", problem);
        at = { day: args.day, start: time, timeZone: studio.timeZone };
      }
      const asked = args.thumbnail?.trim();
      let media = null;
      if (asked?.startsWith("media:") && asked.length > 6) media = asked.slice(6);
      else if (asked && asked !== "youtube") throw new DapiError("invalid-input", "Pass thumbnail as a media id from list_media, such as media:2f9c1e, or youtube.");
      if (!studio.counted.includes(part.vod) && studio.counted.length >= studio.allowance) {
        throw new DapiError("unsupported", studio.ever ? "Free's one stream to try is sent. Paid plans send more each month." : `This month's ${studio.allowance} streams are sent. More come with a bigger plan, or next month.`);
      }
      const post = { title, description, privacy, madeForKids: args.madeForKids ?? false, tags: args.tags ?? [], account: account.id, thumbnail: false, at };
      const stretch = `${hms(part.start_s)}\u2013${hms(part.end_s)}`;
      if (backend.confirm && !await backend.confirm({ post, youtube: account.handle, stretch, stream: part.stream.title ?? "" })) {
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
        ...unverified ? { note: unverified } : {}
      };
    }
  };
}

// apps/web/src/dapi/server/vods.ts
var THUMBNAIL_BYTES = 2 * 1024 ** 2;
function dayOf(iso, zone) {
  const at = Date.parse(iso ?? "");
  return Number.isFinite(at) ? new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: zone }).format(at) : "";
}
function vodBackend(store, scope, now, site) {
  if (scope.role !== "owner") throw new DapiError("unsupported", "VOD Studio works in your own workspaces. Switch to one of yours in plan.video, then try again.");
  const workspace = scope.workspace;
  return {
    async studio() {
      const found = await store.vodStudio(workspace);
      return {
        timeZone: scope.timeZone,
        youtube: scope.connections.filter((account) => account.platform === "youtube").map((account) => ({ id: account.id, handle: account.handle, ready: account.ready })),
        channels: found.channels,
        parts: found.parts,
        streams: found.streams,
        moments: found.moments,
        allowance: found.allowance,
        counted: found.counted,
        ever: found.ever
      };
    },
    broadcasts: (login) => store.vodBroadcasts(login),
    hear: (channel, vod, stream, seconds) => store.hearVod(workspace, channel, vod, stream, Math.round(seconds)),
    ask: (stream, question) => store.askVod(stream, question),
    findWords: async (stream, find) => {
      const found = await store.vodWords(stream, { find });
      return { matches: found.matches ?? [], more: !!found.more };
    },
    wordsIn: async (stream, from, to) => (await store.vodWords(stream, { from, to })).words ?? [],
    savePart: (channel, vod, stream, part) => store.saveVodPart(workspace, channel, vod, stream, part),
    queuePart: (part, post) => store.queueVodPart(workspace, part, post),
    longUploads: async (account) => (await store.network(scope, "youtube/long-uploads", { connectionId: account })).longUploads,
    async thumbnail(part, media) {
      const item = scope.library.find((found) => found.id === media);
      if (!item) throw new DapiError("not-found", "That picture isn't in the media library. Find one with list_media.");
      if (item.kind !== "image" || !/^image\/(jpeg|png)$/.test(item.type)) throw new DapiError("invalid-input", "YouTube takes JPEG or PNG thumbnails.");
      if (item.size > THUMBNAIL_BYTES) throw new DapiError("invalid-input", "YouTube takes thumbnails up to 2 MB. Pick a smaller picture.");
      await store.vodThumbnail(workspace, part.id, item.id);
    },
    facts(part, channel, parts) {
      const siblings = parts.filter((other) => other.vod === part.vod && other.channel_id === part.channel_id && other.state !== "dismissed").sort((a, b) => a.start_s - b.start_s);
      const index = siblings.findIndex((other) => other.id === part.id);
      return {
        title: part.stream.title?.trim() || "Stream",
        game: part.label || part.stream.game || "",
        date: dayOf(part.stream.createdAt, scope.timeZone),
        part: siblings.length > 1 ? `Part ${(index < 0 ? siblings.length : index) + 1}` : "",
        channel: channel.twitch_name || channel.twitch_login
      };
    },
    now: () => now,
    site
  };
}
var vodToolsFor = (store, scope, now, site) => createVodTools(vodBackend(store, scope, now, site));

// apps/web/src/dapi/server/posts.ts
var SCHEDULED_LIMIT = "On the Free plan, plan.video sends 10 posts a month across your accounts, and this one would go past that. Upgrade for unlimited posts.";
var CONFLICT = "The post changed in plan.video while this was saved, so nothing was changed. Read it again with list_posts and try again.";
var SEND_WAIT_MS = 12e4;
var SEND_LOOK_MS = 3e3;
function createPostingTools(store, given = {}) {
  const options = {
    now: given.now ?? Date.now,
    sleep: given.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
    site: (given.site ?? "https://plan.video").replace(/\/$/, "")
  };
  return {
    handles: (name) => Object.hasOwn(HANDLERS, name) || name === "social_schema",
    async run(name, input) {
      if (!Object.hasOwn(HANDLERS, name) && name !== "social_schema") return { text: `There is no tool named ${name}.`, error: true };
      const schema = name === listMedia.name ? listMedia.input : name === analytics.name ? analytics.input : toolByName(name).input;
      const parsed = schema.safeParse(input ?? {});
      if (!parsed.success) {
        const problems = parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ");
        return { text: `The arguments don't fit ${name}: ${problems}`, error: true };
      }
      try {
        if (name === "social_schema") return { text: JSON.stringify(socialSchemaView(parsed.data.platform)), error: false };
        const session = { scope: await store.context(), store, now: options.now(), options };
        const output = await HANDLERS[name](session, parsed.data);
        return { text: JSON.stringify(output), error: false };
      } catch (error) {
        if (error instanceof TypeError || error instanceof RangeError || error instanceof ReferenceError || error instanceof SyntaxError) {
          console.error(`[mcp] ${name} failed`, error);
          return { text: "plan.video couldn't do that. Try again in a minute.", error: true };
        }
        const message = error.message || String(error);
        return { text: isDapiError(error) ? `${error.code}: ${message}` : message, error: true };
      }
    }
  };
}
var HANDLERS = {
  social_accounts: socialAccounts2,
  list_media: listMedia2,
  list_posts: listPosts2,
  schedule_post: schedulePost2,
  copy_post: copyPost2,
  update_post: updatePost2,
  delete_post: deletePost2,
  publish_post: publishPost2,
  ask_for_approval: askForApproval2,
  tiktok_creator: tiktokCreator2,
  analytics: (session, args) => readAnalytics(session.store, session.scope, args, session.now),
  vod_streams: (session, args) => vodToolsFor(session.store, session.scope, session.now, session.options.site).streams(args),
  vod_moments: (session, args) => vodToolsFor(session.store, session.scope, session.now, session.options.site).moments(args),
  vod_words: (session, args) => vodToolsFor(session.store, session.scope, session.now, session.options.site).words(args),
  save_vod_part: (session, args) => vodToolsFor(session.store, session.scope, session.now, session.options.site).savePart(args),
  publish_vod_part: (session, args) => vodToolsFor(session.store, session.scope, session.now, session.options.site).publishPart(args)
};
var connected = (scope) => scope.connections.filter((account) => isPlatform(account.platform));
function accountsFor(scope, platform, choices) {
  const list = scope.connections.filter((account) => account.platform === platform);
  const chosen = readChoices(choices)[platform] ?? [];
  if (chosen.length) return list.filter((account) => chosen.includes(account.id));
  return list.length === 1 ? list : [];
}
var scheduledLimit2 = (scope) => scope.role === "owner" && scope.level <= 1 ? FREE_POSTS_PER_MONTH : void 0;
function sendsOf(session, post) {
  const accounts = new Set(post.platforms.flatMap((platform) => accountsFor(session.scope, platform, post.accounts).map((account) => account.id))).size;
  return runTimes(post, session.scope.timeZone, session.now).flatMap((at) => Array(accounts).fill(at));
}
async function monthlySends(session, except) {
  const [sent2, rows] = await Promise.all([session.store.sentPosts(session.scope), session.store.posts(session.scope, { status: "scheduled" })]);
  return [...sent2.filter((at) => at > session.now - MONTH_MS), ...rows.filter((row) => row.id !== except).flatMap((row) => sendsOf(session, row.data))];
}
async function refuseOverLimit(session, next, before) {
  const limit = scheduledLimit2(session.scope);
  if (limit === void 0) return;
  const added = sendsOf(session, next);
  if (!added.length || before && within(added, sendsOf(session, before))) return;
  if (overMonth(await monthlySends(session, next.id), added, limit)) throw new DapiError("invalid-input", SCHEDULED_LIMIT);
}
function deliveriesOf(row) {
  const out = {};
  for (const [platform, delivery] of Object.entries(row.deliveries ?? {})) {
    if (!delivery) continue;
    const state = delivery.state === "sent" || delivery.state === "failed" ? delivery.state : "sending";
    out[platform] = { state, ...delivery.error ? { error: delivery.error } : {}, ...delivery.url ? { url: delivery.url } : {}, attempts: 0, at: "" };
  }
  return out;
}
var viewOf = (session, row, warnings = []) => postViewOf({ ...row.data, deliveries: deliveriesOf(row) }, { connections: session.scope.connections, timeZone: session.scope.timeZone }, warnings);
async function postById(session, id) {
  const [row] = await session.store.posts(session.scope, { id });
  if (!row) throw new DapiError("not-found", "This post no longer exists.");
  return row;
}
function fromLibrary(scope, media) {
  const items = (typeof media === "string" ? [media] : media).map((reference) => {
    const trimmed = reference.trim();
    if (!trimmed.startsWith("media:")) throw new DapiError("invalid-input", "Pass a media id from list_media, such as media:2f9c1e. Paths and URLs aren't attached.");
    const item = scope.library.find((row) => row.id === trimmed.slice("media:".length));
    if (!item) throw new DapiError("not-found", "That file is no longer in the media library. Ask the user to add it in the dashboard's Library.");
    if (item.kind === "audio") throw new DapiError("invalid-input", "A post can't be a song alone. Pass a video or a picture from list_media.");
    return item;
  });
  const first = items[0];
  const names = items.map(({ name, type, lastModified }) => ({ name, type, lastModified }));
  const from = items.map((item) => `media/${item.id}`);
  if (first.kind === "video") {
    if (items.length > 1) throw new DapiError("invalid-input", "A post takes one video, or up to 35 pictures. Attach the video on its own.");
    return { from, names, kind: "video", media: { kind: "video", duration: first.duration, width: first.width, height: first.height, bytes: first.size } };
  }
  if (items.some((item) => item.kind === "video")) throw new DapiError("invalid-input", "A post takes one video, or up to 35 pictures, not both.");
  const mixedShapes = first.width > 0 && items.some((item) => !isAspect(item.width, item.height, first.width / first.height));
  return { from, names, kind: "image", media: { kind: "images", count: items.length, width: first.width, height: first.height, mixedShapes } };
}
function onPost(post, ids) {
  if (!ids.length) return null;
  const details = ids.map((id) => post.media?.find((item) => item.id === id) ?? { id, name: "", type: "", lastModified: 0 });
  const names = details.map(({ name, type, lastModified }) => ({ name, type, lastModified }));
  const from = ids.map((id) => `posts/${id}`);
  if (details.some((item) => item.type.startsWith("video/"))) return { from, names, kind: "video", media: { kind: "video", duration: 0, width: 0, height: 0 } };
  return { from, names, kind: "image", media: { kind: "images", count: ids.length, width: 0, height: 0, mixedShapes: false } };
}
function savedMedia(post) {
  const own = {};
  for (const platform of Object.keys(post.ownFiles ?? {})) {
    const attached = onPost(post, post.ownFiles?.[platform] ?? []);
    if (attached) own[platform] = attached;
  }
  const shared = post.files ? onPost(post, post.files) : post.media?.some((item) => item.id === post.id) ? onPost(post, [post.id]) : null;
  return { shared, own };
}
var mediaOn = (shared, own) => (platform) => (own[platform] ?? shared)?.media ?? null;
var kindOf = (shared, own) => {
  const all = [shared, ...Object.values(own)].filter((item) => !!item);
  return all.some((item) => item.kind === "video") ? "video" : all.length ? "image" : "text";
};
var isReel = (shared, own) => {
  const files = own.instagram ?? shared;
  return files?.kind === "video" && files.names.length === 1;
};
var knownShape = (media) => media && media.width > 0 ? media : null;
async function copyOnto(session, postId, shared, own) {
  const ids = /* @__PURE__ */ new Map();
  const details = [];
  const at = new Date(session.now).toISOString();
  const idOf = (from, names) => {
    let id = ids.get(from);
    if (!id) {
      id = `${postId}_${newId().replace(/-/g, "").slice(0, 12)}`;
      ids.set(from, id);
      details.push({ id, name: names.name || "file", type: names.type, lastModified: names.lastModified, cloud: { key: `posts/${session.scope.owner}/${id}`, at } });
    }
    return id;
  };
  const listOf = (attached) => attached.from.map((from, index) => idOf(from, attached.names[index]));
  const files = shared ? listOf(shared) : [];
  const ownFiles = Object.fromEntries(Object.entries(own).flatMap(([platform, attached]) => attached ? [[platform, listOf(attached)]] : []));
  if (ids.size) await session.store.copyFiles(session.scope, [...ids].map(([from, to]) => ({ from, to })));
  return { files, ownFiles, media: details };
}
function withOwnCaptions(post, own) {
  const shared = (post.description ?? "").trim();
  const isOwn = (words) => !!words?.trim() && words.trim() !== shared;
  const captions = {};
  for (const platform of post.platforms) {
    const words = own[platform];
    if (platform !== "youtube" && isOwn(words)) captions[platform] = words;
  }
  const next = { ...post, captions };
  if (!Object.keys(captions).length) delete next.captions;
  if (next.youtube) next.youtube = { ...next.youtube, description: post.platforms.includes("youtube") && isOwn(own.youtube) ? own.youtube : "" };
  return next;
}
function ownCaptions(post) {
  const shared = (post.description ?? "").trim();
  const own = {};
  for (const platform of post.platforms) {
    const words = platform === "youtube" ? post.youtube?.description : post.captions?.[platform];
    if (words?.trim() && words.trim() !== shared) own[platform] = words;
  }
  return own;
}
async function written(session, post, base) {
  const saved = await session.store.save(session.scope, post, base);
  if ("conflict" in saved) throw new DapiError("busy", CONFLICT);
  return { id: post.id, version: saved.version, data: post, deliveries: {} };
}
async function creatorOf(session, account) {
  try {
    const answer = await session.store.network(session.scope, "tiktok/creator", { connectionId: account.id });
    const creator = readTikTokCreator(answer.data ?? {});
    if (!creator) throw new Error("TikTok didn't say who can watch this post. Try again in a minute.");
    return creator;
  } catch (cause) {
    throw new DapiError("unsupported", `TikTok (${account.handle}): ${cause.message}`, { cause });
  }
}
var headedToProfile = (platforms, tiktok) => platforms.includes("tiktok") && !tiktok?.inbox;
var tiktokHeld = (session) => `Saved as a draft: TikTok asks the user to accept its terms in plan.video before a post goes to their profile. Tell them to open it in plan.video's calendar (${session.options.site}/dashboard) and press Schedule. Other networks on this post wait with it: to schedule them now, make them a post of their own. Or set tiktok.inbox true to send it to their TikTok inbox at its time, where they finish it in TikTok.`;
var withRules = (session, saved, next) => approvalRules(saved, next, { approver: session.scope.role !== "member", membersNeedApproval: session.scope.membersNeedApproval }, new Date(session.now).toISOString());
async function saveNew(session, args, shared, own, youtubeBefore, instagramBefore) {
  const { scope } = session;
  const platforms = sortPlatforms(args.platforms);
  refuseSoon(platforms);
  const choices = pickAccounts(connected(scope), platforms, args.accounts);
  const zone = scope.timeZone;
  const day = args.day ?? dayKeyAt(session.now, zone);
  if (!isDateKey(day)) throw new DapiError("invalid-input", "Day is YYYY-MM-DD.");
  const scheduling = args.draft !== true;
  if (scheduling && (args.day === void 0 || args.time === void 0)) {
    throw new DapiError("invalid-input", "Pass a day and a time to schedule, or draft true to save it without a send time.");
  }
  const time = args.time ? clock(args.time) : null;
  const when = momentOf(day, time ?? "00:00", zone);
  if (!when) throw new DapiError("invalid-input", "Pick a date and a time.");
  if (scheduling) {
    const problem = inEnglish(() => scheduleProblem(when, zone, session.now));
    if (problem) throw new DapiError("invalid-input", problem);
  }
  const caption = args.caption;
  const title = postTitle(args.youtube?.title || caption, shared?.names[0]?.name.replace(/\.[^.]+$/, "") || "Untitled post");
  const media = mediaOn(shared, own);
  const youtube = youtubeOf(args.youtube, youtubeBefore, platforms, caption, knownShape(media("youtube")));
  const tiktok = platforms.includes("tiktok") ? tiktokOf(args.tiktok) : void 0;
  const instagram = instagramOf(args.instagram, instagramBefore, platforms);
  const held = scheduling && headedToProfile(platforms, tiktok);
  requireTikTok(platforms, tiktok, scheduling && !held);
  const warnings = assertFits({ kind: kindOf(shared, own), platforms, caption, title: youtube?.title || title, media });
  if (held) warnings.push(tiktokHeld(session));
  if (instagram?.trial && !isReel(shared, own)) warnings.push(NOT_A_TRIAL_REEL);
  const { repeat, repeatEnd } = repeatOf(args.repeat, day);
  const thread = threadOf(args.thread, platforms);
  const id = newId();
  const recurrence = repeat || null;
  const post = withRules(session, void 0, withOwnCaptions(
    {
      allDay: !scheduling && !time,
      calendarId: scope.calendarId,
      createdAt: new Date(session.now).toISOString(),
      day,
      description: caption.trim() || null,
      duration: !scheduling && !time ? 24 * 60 : 15,
      id,
      link: args.link?.trim() || null,
      platforms,
      accounts: choices,
      projectId: null,
      coverTime: null,
      ...tiktok ? { tiktok } : {},
      ...youtube ? { youtube } : {},
      ...instagram ? { instagram } : {},
      ...thread?.length ? { thread } : {},
      recurrence,
      recurrenceExceptions: [],
      recurrenceEnd: recurrence ? resolveRepeatEnd(repeatEnd || void 0, recurrence, day) : null,
      sendFrom: new Date(session.now).toISOString(),
      start: time ?? "00:00",
      status: scheduling && !held ? "scheduled" : "draft",
      timeZone: zone,
      title: title || "Untitled post"
    },
    { youtube: youtube?.description }
  ));
  await refuseOverLimit(session, post);
  if (shared || Object.keys(own).length) Object.assign(post, await copyOnto(session, id, shared, own));
  const row = await written(session, post, null);
  return viewOf(session, row, [...warnings, ...heldWarning(post, scheduling && !held)]);
}
async function socialAccounts2(session) {
  const { scope } = session;
  const limit = scheduledLimit2(scope);
  const scheduledRoom = limit === void 0 ? null : roomNow(await monthlySends(session), session.now, limit);
  return {
    timeZone: scope.timeZone,
    accounts: connected(scope).map((account) => {
      const publishes = PUBLISHES.has(account.platform);
      return { id: account.id, platform: account.platform, handle: account.handle, publishes, ready: publishes && account.ready, scheduledRoom };
    })
  };
}
async function listMedia2(session, args) {
  const words = (args.search ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const matched = session.scope.library.filter((item) => item.kind !== "audio" && (!args.kind || item.kind === args.kind) && words.every((word) => item.name.toLowerCase().includes(word))).sort((a, b) => a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0);
  return {
    total: matched.length,
    media: matched.slice(0, args.limit ?? 30).map((item) => ({
      id: `media:${item.id}`,
      name: item.name,
      kind: item.kind,
      seconds: Math.round(item.duration * 10) / 10,
      width: item.width,
      height: item.height,
      bytes: item.size,
      added: item.createdAt,
      uses: item.uses
    }))
  };
}
async function listPosts2(session, args) {
  const { scope } = session;
  if (args.id) return { timeZone: scope.timeZone, total: 1, posts: [viewOf(session, await postById(session, args.id))] };
  if (args.from && !isDateKey(args.from)) throw new DapiError("invalid-input", "from is YYYY-MM-DD.");
  if (args.to && !isDateKey(args.to)) throw new DapiError("invalid-input", "to is YYYY-MM-DD.");
  const rows = await session.store.posts(scope, { status: args.status, from: args.from, to: args.to });
  const matched = rows.filter((row) => !args.platform || row.data.platforms.includes(args.platform));
  const sorted = matched.sort((a, b) => a.data.day.localeCompare(b.data.day) || a.data.start.localeCompare(b.data.start));
  return { timeZone: scope.timeZone, total: sorted.length, posts: sorted.slice(0, args.limit ?? 50).map((row) => viewOf(session, row)) };
}
async function schedulePost2(session, args) {
  const { media, ...rest } = args;
  return saveNew(session, rest, media ? fromLibrary(session.scope, media) : null, {});
}
async function copyPost2(session, args) {
  const original = (await postById(session, args.id)).data;
  const platforms = sortPlatforms(args.platforms ?? original.platforms.filter(isPlatform));
  if (platforms.length === 0) throw new DapiError("invalid-input", "The original has no platform. Pass platforms for the copy.");
  const kept = Object.entries(readChoices(original.accounts)).flatMap(
    ([platform, ids]) => platforms.includes(platform) ? keptAccountIds(connected(session.scope), platform, ids ?? []) : []
  );
  const { shared, own } = savedMedia(original);
  const youtube = original.youtube;
  const tiktok = original.tiktok;
  const promotion = tiktok ? tiktok.yourBrand && tiktok.brandedContent ? "both" : tiktok.yourBrand ? "your_brand" : tiktok.brandedContent ? "branded_content" : "none" : void 0;
  return saveNew(
    session,
    {
      caption: args.caption ?? original.description ?? "",
      platforms,
      accounts: args.accounts ?? (kept.length > 0 ? kept : void 0),
      day: args.day,
      time: args.time,
      draft: args.draft,
      link: original.link || void 0,
      thread: args.thread ?? (original.thread ?? []).map((reply) => ({ text: reply.text, delayMinutes: reply.delay })),
      youtube: youtube ? { title: youtube.title, privacy: youtube.privacy, madeForKids: youtube.madeForKids, tags: youtube.tags } : void 0,
      tiktok: tiktok || args.tiktok ? {
        ...tiktok ? { privacy: tiktok.privacy, comments: tiktok.comments, duet: tiktok.duet, stitch: tiktok.stitch, promotion, inbox: tiktok.inbox } : {},
        ...definedOnly(args.tiktok)
      } : void 0,
      instagram: args.instagram
    },
    shared,
    own,
    youtube,
    original.instagram
  );
}
async function updatePost2(session, args) {
  const { scope } = session;
  const row = await postById(session, args.id);
  const existing = row.data;
  if (existing.status === "posted") throw new DapiError("invalid-input", "Posted posts stay as they went out. Post again to make a copy you can change.");
  const platforms = args.platforms ? sortPlatforms(args.platforms) : sortPlatforms(existing.platforms.filter(isPlatform));
  if (platforms.length === 0) throw new DapiError("invalid-input", "Pick at least one platform.");
  refuseSoon(platforms, existing.platforms);
  const choices = mergeAccountChoices(connected(scope), platforms, args.accounts, existing.accounts);
  const attached = args.media ? { shared: fromLibrary(scope, args.media), own: {} } : savedMedia(existing);
  const caption = args.caption ?? existing.description ?? "";
  const own = caption.trim() === (existing.description ?? "").trim() ? ownCaptions(existing) : {};
  const zone = existing.timeZone || scope.timeZone;
  const day = args.day ?? existing.day;
  if (!isDateKey(day)) throw new DapiError("invalid-input", "Day is YYYY-MM-DD.");
  const time = args.time ? clock(args.time) : existing.allDay ? null : existing.start;
  let status = existing.status;
  if (args.draft === false && awaitingApproval(existing)) throw new DapiError("invalid-input", AWAITING_APPROVAL);
  if (args.draft === true) status = "draft";
  else if (args.draft === false) status = "scheduled";
  else if (args.day !== void 0 && args.time !== void 0 && existing.status === "draft" && !awaitingApproval(existing)) status = "scheduled";
  const at = time ? momentOf(day, time, zone) : null;
  if (status === "scheduled") {
    if (!time) throw new DapiError("invalid-input", "A scheduled post needs a time. Pass one, or draft true.");
    const problem = inEnglish(() => scheduleProblem(at, zone, session.now));
    if (problem) throw new DapiError("invalid-input", problem);
  }
  const madeTitles = /* @__PURE__ */ new Set([postTitle(existing.description ?? "", ""), postTitle(existing.description ?? "", "Untitled post")]);
  const oldYouTubeTitle = existing.youtube?.title?.trim() ?? "";
  const ownTitle = platforms.includes("youtube") && oldYouTubeTitle && !madeTitles.has(oldYouTubeTitle) ? oldYouTubeTitle : "";
  const fileTitle = attached.shared?.names[0]?.name.replace(/\.[^.]+$/, "");
  const title = args.youtube?.title?.trim() || (args.caption !== void 0 ? ownTitle || postTitle(caption, fileTitle || existing.title) : existing.title);
  const media = mediaOn(attached.shared, attached.own);
  const youtube = youtubeOf(args.youtube, existing.youtube, platforms, caption, knownShape(media("youtube")), args.caption !== void 0 ? title : existing.youtube?.title);
  const tiktok = platforms.includes("tiktok") ? tiktokOf(args.tiktok, existing.tiktok) : void 0;
  const instagram = instagramOf(args.instagram, existing.instagram, platforms);
  const retimedOnly = Object.entries(args).every(([key, value]) => value === void 0 || ["id", "day", "time", "draft", "repeat"].includes(key));
  const accepted = existing.status === "scheduled" && headedToProfile(existing.platforms, existing.tiktok) && retimedOnly;
  const held = status === "scheduled" && headedToProfile(platforms, tiktok) && !accepted;
  if (held) status = "draft";
  requireTikTok(platforms, tiktok, status === "scheduled");
  const warnings = [
    ...assertFits({ kind: kindOf(attached.shared, attached.own), platforms, caption, own, title: youtube?.title || title, media }),
    ...removedAccountNotes(connected(scope), platforms, choices)
  ];
  if (held) warnings.push(tiktokHeld(session));
  if (instagram?.trial && !isReel(attached.shared, attached.own)) warnings.push(NOT_A_TRIAL_REEL);
  const retimed = day !== existing.day || (time ?? "00:00") !== existing.start || !time !== existing.allDay || status !== existing.status;
  const built = args.repeat ? repeatOf(args.repeat, day) : null;
  const recurrence = args.repeat === null ? null : built ? built.repeat || null : existing.recurrence;
  const recurrenceEnd = args.repeat === null ? null : built ? recurrence ? resolveRepeatEnd(built.repeatEnd || void 0, recurrence, day) : null : existing.recurrenceEnd ?? null;
  if (recurrenceEnd && recurrenceEnd < day) throw new DapiError("invalid-input", "Pick an end on or after the first post.");
  const thread = threadOf(args.thread, platforms);
  const next = {
    ...existing,
    allDay: !time,
    day,
    start: time ?? "00:00",
    title: title.trim() || existing.title,
    description: caption.trim() || null,
    duration: !time ? 24 * 60 : existing.allDay ? 15 : existing.duration,
    link: args.link !== void 0 ? args.link.trim() || null : existing.link,
    platforms,
    accounts: choices,
    recurrence,
    recurrenceEnd,
    recurrenceExceptions: day !== existing.day || recurrence !== existing.recurrence ? [] : existing.recurrenceExceptions,
    status
  };
  if (tiktok) next.tiktok = tiktok;
  else delete next.tiktok;
  if (youtube) next.youtube = youtube;
  else delete next.youtube;
  if (instagram) next.instagram = instagram;
  else delete next.instagram;
  const replies = thread === void 0 ? existing.thread : thread;
  if (replies?.length) next.thread = replies;
  else delete next.thread;
  const changedTiming = retimed || recurrence !== existing.recurrence || recurrenceEnd !== (existing.recurrenceEnd ?? null);
  if (changedTiming) next.sendFrom = new Date(session.now).toISOString();
  const revised = withRules(session, existing, withOwnCaptions(next, own));
  await refuseOverLimit(session, revised, existing);
  if (args.media && attached.shared) {
    const copied = await copyOnto(session, existing.id, attached.shared, {});
    revised.files = copied.files;
    delete revised.ownFiles;
    const replyFiles = new Set((revised.thread ?? []).flatMap((reply) => reply.files ?? []));
    revised.media = [...(existing.media ?? []).filter((item) => replyFiles.has(item.id)), ...copied.media];
  }
  const saved = await written(session, revised, row.version);
  return viewOf(session, saved, [...warnings, ...heldWarning(revised, status === "scheduled")]);
}
async function deletePost2(session, { id }) {
  const row = await postById(session, id);
  if (row.data.status === "posted") throw new DapiError("invalid-input", "Posted posts stay as they went out. Post again to make a copy you can change.");
  const removed = await session.store.remove(session.scope, id, row.version);
  if ("conflict" in removed) throw new DapiError("busy", CONFLICT);
  return { id, deleted: true };
}
async function tiktokCreator2(session, { account: requested }) {
  const choices = pickAccounts(connected(session.scope), ["tiktok"], requested ? [requested] : void 0);
  const account = accountsFor(session.scope, "tiktok", choices)[0];
  if (!account) throw new DapiError("invalid-input", "Connect TikTok in Connections first.");
  if (!account.ready) throw new DapiError("invalid-input", `Connect ${account.handle} in Connections again: plan.video has its name but no TikTok login.`);
  return tiktokCreatorView(account.id, await creatorOf(session, account));
}
function filesFor(post, platform) {
  const ids = post.ownFiles?.[platform] ?? post.files;
  if (ids) return [...ids];
  return post.media?.some((item) => item.id === post.id) ? [post.id] : [];
}
var isVideo = (file) => !!file && (file.type.startsWith("video/") || /\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name));
var platformName2 = (id) => isPlatform(id) ? socialPlatform(id).name : id;
function deliveryErrors(row) {
  const lines = Object.entries(row.deliveries ?? {}).flatMap(
    ([id, delivery]) => !delivery || delivery.state === "sent" ? [] : [`${platformName2(id)}: ${delivery.error ?? "was not published."}`]
  );
  return lines.join(" ") || "The post was not published.";
}
async function publishPost2(session, { id }) {
  const { scope } = session;
  const row = await postById(session, id);
  let post = row.data;
  if (post.status === "posted") throw new DapiError("invalid-input", "This post already went out.");
  if (awaitingApproval(post)) throw new DapiError("invalid-input", AWAITING_APPROVAL);
  if (headedToProfile(post.platforms, post.tiktok)) {
    throw new DapiError(
      "invalid-input",
      `TikTok asks the user to accept its terms in plan.video before a post goes to their profile. Tell them to open this post in plan.video's calendar (${session.options.site}/dashboard) and press Post now. Or update it with tiktok.inbox true and publish it to their TikTok inbox, where they finish it in TikTok.`
    );
  }
  const foreign = post.platforms.filter((platform) => !PUBLISHES.has(platform));
  if (foreign.length > 0) {
    const names = foreign.map(platformName2);
    throw new DapiError(
      "unsupported",
      `plan.video sends ${inEnglish(() => listNames(PUBLISHING_PLATFORMS))} only. ${names.join(", ")} ${names.length === 1 ? "is" : "are"} not sent. Take ${names.length === 1 ? "it" : "them"} off the post, or leave this post on the calendar.`
    );
  }
  if (post.platforms.length === 0) throw new DapiError("invalid-input", "This post has no platform to send to.");
  for (const platform of post.platforms) {
    const name = platformName2(platform);
    const chosen = accountsFor(scope, platform, post.accounts);
    if (chosen.length > 1) throw new DapiError("invalid-input", `Publishing sends one ${name} account. This post has ${chosen.length}. Leave one on it.`);
    if (chosen.some((account) => account.ready)) continue;
    const unnamed = (readChoices(post.accounts)[platform] ?? []).length === 0;
    const others = connected(scope).filter((account) => account.platform === platform).length;
    if (unnamed && others > 1) throw new DapiError("invalid-input", `${name} has more than one account. Update the post with the account id to publish.`);
    if (!unnamed && chosen.length === 0 && others > 0) throw new DapiError("invalid-input", `The ${name} account this post named was removed. Update the post with a ${name} account id, then publish.`);
    throw new DapiError("invalid-input", `Connect ${name} in Connections. A name alone can't publish.`);
  }
  if (post.platforms.includes("youtube") && !(post.youtube?.title || post.title).trim()) throw new DapiError("invalid-input", "Add a YouTube title, then publish.");
  for (const platform of post.platforms.filter((item) => NEEDS_FILE.has(item))) {
    const files2 = filesFor(post, platform);
    if (!files2.length) throw new DapiError("invalid-input", platform === "youtube" ? "Attach a video before publishing." : "Attach a video or pictures before publishing.");
    if (platform === "youtube" && !files2.some((file) => isVideo(post.media?.find((item) => item.id === file)))) {
      throw new DapiError("wrong-kind", "YouTube needs a video. This post has pictures.");
    }
  }
  const files = /* @__PURE__ */ new Set([...post.platforms.flatMap((platform) => filesFor(post, platform)), ...(post.thread ?? []).flatMap((reply) => reply.files ?? [])]);
  if ([...files].some((file) => !post.media?.find((item) => item.id === file)?.cloud)) {
    throw new DapiError("invalid-input", "Its files haven't reached plan.video's storage yet. Ask the user to open plan.video where the post was made, so they finish uploading, then try again.");
  }
  const warnings = [];
  let base = row.version;
  const save = async (next) => {
    const saved = await session.store.save(scope, next, base);
    if ("conflict" in saved) throw new DapiError("busy", CONFLICT);
    base = saved.version;
    post = next;
  };
  const before = { day: post.day, start: post.start, allDay: post.allDay };
  const zone = post.timeZone || scope.timeZone;
  const at = momentOf(post.day, post.allDay ? "00:00" : post.start, zone);
  const failedBefore = Object.values(row.deliveries ?? {}).some((delivery) => delivery?.state === "failed");
  const shift = !post.recurrence && !failedBefore && !!at && at.getTime() > session.now;
  if (shift) await save({ ...post, day: dayKeyAt(session.now, zone), start: clockAt(session.now, zone), allDay: false });
  let handed;
  try {
    handed = await session.store.send(scope, id);
  } catch (error) {
    throw await afterRefusedSend(session, id, shift ? before : null, error);
  }
  const targets = handed.filter((delivery) => PUBLISHES.has(delivery.platform) && delivery.state !== "sent");
  const missing = targets.filter((delivery) => delivery.connection_id === "none");
  let latest = await postById(session, id);
  const settled = (current2) => targets.every((delivery) => ["sent", "failed"].includes(current2.deliveries[delivery.platform]?.state ?? "") || delivery.connection_id === "none");
  for (let waited = 0; !settled(latest) && waited < SEND_WAIT_MS; waited += SEND_LOOK_MS) {
    await session.options.sleep(SEND_LOOK_MS);
    latest = await postById(session, id);
  }
  const failed = missing.length > 0 || targets.some((delivery) => latest.deliveries[delivery.platform]?.state === "failed");
  if (!failed && !settled(latest)) return viewOf(session, latest, [...warnings, "It's still going out. Check with list_posts in a minute: don't publish it again."]);
  if (!failed) return viewOf(session, latest, warnings);
  if (shift && latest.data.status !== "posted") {
    const back = await session.store.save(scope, { ...latest.data, ...before }, latest.version);
    if ("conflict" in back) warnings.push("Its time couldn't be put back, so it shows at the time it was tried.");
  }
  const reasons = [...missing.map((delivery) => `${platformName2(delivery.platform)}: ${delivery.error ?? "no login to send with."}`), deliveryErrors(latest)];
  throw new DapiError("unsupported", [...new Set(reasons)].join(" "));
}
async function afterRefusedSend(session, id, before, error) {
  const latest = await postById(session, id).catch(() => null);
  if (!latest) return error;
  if (Object.keys(latest.deliveries).length) {
    return new DapiError("busy", `${error.message} It may be going out anyway: check with list_posts in a minute, and don't publish it again.`);
  }
  const zone = latest.data.timeZone || session.scope.timeZone;
  const back = before ? { ...latest.data, ...before } : latest.data;
  const at = momentOf(back.day, back.allDay ? "00:00" : back.start, zone);
  const due = back.status === "scheduled" && !back.recurrence && (!at || at.getTime() <= session.now);
  if (before || due) {
    const saved = await session.store.save(session.scope, due ? { ...back, status: "draft" } : back, latest.version);
    if ("conflict" in saved) return new DapiError("busy", `${error.message} The post changed meanwhile: check it with list_posts.`);
  }
  return due ? new DapiError("unsupported", `${error.message} It's saved as a draft, so it won't go out by itself.`) : error;
}
function snapshotOf(session, post) {
  const files = (post.files ?? (post.media?.some((item) => item.id === post.id) ? [post.id] : [])).map((id) => post.media?.find((item) => item.id === id)).filter((file) => !!file?.cloud);
  const captions = ownCaptions(post);
  return {
    title: post.title,
    caption: post.description ?? "",
    ...Object.keys(captions).length ? { captions } : {},
    platforms: post.platforms.map((id) => {
      const accounts = accountsFor(session.scope, id, post.accounts);
      return { id, name: platformName2(id), handles: accounts.map((account) => account.handle), avatars: accounts.map(() => "") };
    }),
    day: post.day,
    start: post.start,
    allDay: post.allDay,
    timeZone: post.timeZone ?? null,
    status: post.status === "scheduled" ? "draft" : post.status,
    media: files[0] ? isVideo(files[0]) ? "video" : "image" : null,
    ...files.length && (files.length > 1 || files[0].id !== post.id) ? { files: files.map((file) => file.id) } : {},
    ...post.story ? { story: true } : {},
    youtubeTitle: post.youtube?.title || null,
    ...post.platforms.includes("pinterest") && post.pinterest?.title ? { pinterestTitle: post.pinterest.title } : {},
    ...!post.story && post.thread?.some((reply) => reply.text.trim()) ? { thread: post.thread.flatMap((reply) => reply.text.trim() ? [reply.text] : []) } : {},
    link: post.link,
    workspaceId: session.scope.workspace
  };
}
async function askForApproval2(session, { id }) {
  const row = await postById(session, id);
  if (row.data.status === "posted") throw new DapiError("invalid-input", "This post has already gone out.");
  const asked = await session.store.askApproval(session.scope, id, row.version, snapshotOf(session, row.data));
  if ("conflict" in asked) throw new DapiError("busy", CONFLICT);
  return { ...viewOf(session, await postById(session, id)), approvalLink: `${session.options.site}/p/${asked.preview}` };
}
export {
  createPostingTools
};
