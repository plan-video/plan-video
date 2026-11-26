// A network's codes, said as what went wrong and what to change. Each is a literal `new PublishError("…")`
// so the dashboard can translate it (scripts/i18n.mjs reads them), and the dashboard picks its button from the
// words: "in Connections" offers a reconnect, and a change to the post offers Fix & retry (publisher.ts).
// None tries again on its own: whether a send may repeat stays with the caller.

import { PublishError } from "./errors.mjs";

/** Instagram's subcodes, from a refused call or in a failed container's status. */
function instagramCode(code) {
  switch (code) {
    case 2207001:
    case 2207032:
    case 2207053:
      return new PublishError("Instagram had a problem on its side. Retry it in a few minutes.");
    case 2207003:
    case 2207052:
      return new PublishError("Instagram couldn't fetch the post's file in time. Retry it in a few minutes.");
    case 2207004:
      return new PublishError("A picture is too large for Instagram. Each can be 8 MB. Use a smaller one, then post it again.");
    case 2207005:
    case 2207023:
      return new PublishError("Instagram can't use one of the post's files. Attach a JPEG picture or an MP4 video, then post it again.");
    case 2207006:
      return new PublishError("Instagram couldn't find the post's file. Retry it in a few minutes.");
    case 2207008:
    case 2207020:
      return new PublishError("Instagram let the post's files expire before it went out. Post it again.");
    case 2207009:
      return new PublishError("Instagram needs a picture between 4:5 and 1.91:1. Crop it to fit, then post it again.");
    case 2207010:
      return new PublishError("Instagram captions can be 2,200 characters with up to 30 hashtags. Shorten the caption for Instagram.");
    case 2207026:
      return new PublishError("Instagram can't use this video. It takes MP4 or MOV videos from 3 seconds to 15 minutes, at 23 to 60 frames a second. Change the video, then post it again.");
    case 2207028:
      return new PublishError("Instagram couldn't make a carousel from these files. A carousel takes 2 to 10 pictures or videos. Change the files, then post it again.");
    case 2207040:
      return new PublishError("Instagram allows up to 20 @mentions in a post. Remove some from the caption, then post it again.");
    case 2207050:
      return new PublishError("Instagram has paused this account. Open the Instagram app and do what it asks, then retry.");
    case 2207051:
      return new PublishError("Instagram held this post back as possible spam. Change the caption, then post it again.");
    case 2207057:
      return new PublishError("Instagram couldn't use the cover's time. Pick a cover inside the video, then post it again.");
    default:
      return null;
  }
}

function facebookCode(code) {
  switch (code) {
    case 506:
      return new PublishError("Facebook already has this post. Change the words, then post it again.");
    case 368:
      return new PublishError("Facebook has stopped this Page from posting for now. Check the Page's notifications on Facebook, then retry.");
    case 324:
      return new PublishError("Facebook couldn't read one of the pictures. Attach it again as a JPEG or PNG, then post it again.");
    case 352:
      return new PublishError("Facebook can't use this video's format. Attach an MP4 or MOV video, then post it again.");
    case 381:
    case 389:
    case 390:
    case 6000:
      return new PublishError("Facebook couldn't fetch the video in time. Retry it in a few minutes.");
    case 1609005:
      return new PublishError("Facebook couldn't open the post's link. Check the link, then post it again.");
    default:
      return null;
  }
}

/** Words for a refused Graph API call, or null to keep Meta's own. */
export function metaWords(network, error) {
  if (!error) return null;
  // Asked for something the login wasn't given, or the app lost its permission.
  if (error.code === 10 || (error.code >= 200 && error.code < 300)) {
    if (network === "instagram") return new PublishError("Instagram didn't let plan.video post for this account. Connect it again in Connections.");
    if (network === "facebook") return new PublishError("Facebook didn't let plan.video post to this Page. Connect the Page again in Connections.");
    if (network === "threads") return new PublishError("Threads didn't let plan.video post for this account. Connect it again in Connections.");
  }
  if (network === "instagram") return instagramCode(error.code === 36003 ? 2207009 : error.subcode) ?? instagramCode(error.code);
  if (network === "facebook") return facebookCode(error.code) ?? facebookCode(error.subcode);
  return null;
}

/** Words for a container that failed: Instagram's status names a subcode, Threads' an error name. */
export function containerWords(network, why) {
  if (typeof why !== "string" || !why) return null;
  if (network === "instagram") {
    const code = why.match(/\b2207\d{3}\b/)?.[0];
    return code ? instagramCode(Number(code)) : null;
  }
  if (network !== "threads") return null;
  switch (why.toUpperCase().replaceAll(" ", "_")) {
    case "FAILED_DOWNLOADING_VIDEO":
      return new PublishError("Threads couldn't fetch the video in time. Retry it in a few minutes.");
    case "FAILED_PROCESSING_VIDEO":
      return new PublishError("Threads couldn't process this video. Export it again as an MP4, then post it again.");
    case "FAILED_PROCESSING_AUDIO":
    case "INVALID_AUDIO_CHANNELS":
    case "INVALID_AUDIO_CHANNEL_LAYOUT":
      return new PublishError("Threads couldn't use this video's sound. It takes mono or stereo. Export the video again, then post it again.");
    case "INVALID_ASPEC_RATIO":
    case "INVALID_ASPECT_RATIO":
      return new PublishError("Threads can't use this video's shape. Crop it closer to 9:16 or 16:9, then post it again.");
    case "INVALID_BIT_RATE":
      return new PublishError("This video's quality is set too high for Threads. Export it again at a lower quality, then post it again.");
    case "INVALID_DURATION":
      return new PublishError("Threads takes videos up to 5 minutes. Trim the video, then post it again.");
    case "INVALID_FRAME_RATE":
      return new PublishError("Threads takes videos at 23 to 60 frames a second. Export it again at 30, then post it again.");
    default:
      return null;
  }
}

/** Words for TikTok's `fail_reason` once it had the post, or null to keep its own. */
export function tiktokWords(reason) {
  switch (reason) {
    case "file_format_check_failed":
      return new PublishError("TikTok can't use this file's format. Attach an MP4, MOV or WebM video, then post it again.");
    case "duration_check_failed":
      return new PublishError("This video's length is more than TikTok allows for this account. Trim the video, then post it again.");
    case "frame_rate_check_failed":
      return new PublishError("TikTok takes videos at 23 to 60 frames a second. Export it again at 30, then post it again.");
    case "picture_size_check_failed":
      return new PublishError("A picture's size doesn't fit TikTok. Use pictures up to 1080 pixels wide, then post it again.");
    case "internal":
      return new PublishError("TikTok had a problem on its side. Retry it in a few minutes.");
    case "video_pull_failed":
    case "photo_pull_failed":
      return new PublishError("TikTok couldn't fetch the post's file in time. Retry it in a few minutes.");
    case "publish_cancelled":
      return new PublishError("The post was cancelled on TikTok's side. Retry to send it again.");
    case "auth_removed":
      return new PublishError("TikTok access was removed. Connect the account again in Connections.");
    case "spam_risk_too_many_posts":
      return new PublishError("This TikTok account has posted as much as TikTok allows for today. Retry tomorrow.");
    case "spam_risk_user_banned_from_posting":
      return new PublishError("TikTok has stopped this account from posting. Check the TikTok app for why.");
    case "spam_risk_too_many_pending_share":
      return new PublishError("This TikTok account has too many drafts waiting in its inbox. Post or delete some in TikTok, then retry.");
    case "spam_risk_text":
      return new PublishError("TikTok held the caption back as possible spam. Change the caption, then post it again.");
    case "spam_risk":
      return new PublishError("TikTok held this post back as possible spam. Change it, then post it again.");
    default:
      return null;
  }
}

/** Words for YouTube's reason codes that services/youtube's own explain() leaves in YouTube's words. */
export function youtubeWords(reason) {
  switch (reason) {
    case "invalidTitle":
      return new PublishError("YouTube didn't take the title. It can be 100 characters, without < or >. Change it, then post it again.");
    case "invalidDescription":
      return new PublishError("YouTube didn't take the description. It can be 5,000 characters, without < or >. Shorten the caption for YouTube.");
    case "invalidCategoryId":
      return new PublishError("YouTube didn't take the video's category. Pick another, then post it again.");
    case "invalidPublishAt":
      return new PublishError("YouTube didn't take the time to publish. Pick a time in the future, then post it again.");
    case "youtubeSignupRequired":
      return new PublishError("This Google account has no YouTube channel yet. Make one on YouTube, then retry.");
    case "mediaBodyRequired":
      return new PublishError("YouTube needs a video. Attach one to the post.");
    case "rateLimitExceeded":
    case "userRateLimitExceeded":
      return new PublishError("YouTube is limiting uploads from this channel for now. Retry it in a few minutes.");
    default:
      return null;
  }
}
