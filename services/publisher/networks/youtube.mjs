import { UNVERIFIED_SECONDS, clip, explain, failureText, longUploadsFor, startUpload } from "../../youtube/handler.mjs";

import { PublishError } from "../errors.mjs";
import { captionOf } from "./text.mjs";

/** Streamed from storage as it goes up, so a whole stream's recording holds about this much memory, like a short. */
const HOLDS = 16 * 1024 * 1024;
/** An upload that moves no bytes for this long, or isn't answered this long after its last, is cut and carried on. */
const IDLE_MS = 2 * 60_000;
/** Most uploads are processed within minutes; one still going after this is taken as posted, since YouTube hasn't turned it down. */
const PROCESSING_MS = 90 * 60_000;
/** YouTube can take a moment to list a video it just took; one still missing after this was deleted there. */
const MISSING_MS = 10 * 60_000;
/** How often a long upload says how far it's got, for the dashboard: one small write each time. */
const REPORT_BYTES = 256 * 1024 * 1024;
/** YouTube's own limit. */
const MAX_VIDEO_BYTES = 256 * 1024 ** 3;
/** YouTube's limit for a custom thumbnail. */
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
/** YouTube refuses a publishAt too close to now, so a video due sooner goes up as asked. */
const SOONEST_PUBLISH_MS = 15 * 60_000;
const THUMBNAIL_URL = "https://www.googleapis.com/upload/youtube/v3/thumbnails/set";

/** The video's status, or null when YouTube has no such video. One YouTube turned down fails with its reason. */
async function videoStatus(accessToken, videoId) {
  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.searchParams.set("part", "status");
  url.searchParams.set("id", videoId);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!response) throw new PublishError("Couldn't reach YouTube. Trying again soon.", { retry: true });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new PublishError(explain(payload), { retry: response.status >= 500 });
  const status = payload?.items?.[0]?.status;
  if (!status) return null;
  if (["failed", "rejected", "deleted"].includes(status.uploadStatus)) throw new PublishError(failureText(status));
  return status;
}

/**
 * Asked before a long VOD Studio part goes up, so a channel YouTube would turn it down for isn't sent gigabytes.
 * "eligible" can outlast verifying in Studio, so it doesn't stop the part: an unverified channel gets YouTube's "length" rejection.
 */
async function mustTakeLong(post, accessToken) {
  if (!(Number(post.vod?.seconds) > UNVERIFIED_SECONDS)) return;
  const { longUploads } = await longUploadsFor(accessToken);
  if (longUploads === "disallowed") throw new PublishError("YouTube doesn't let this channel post videos over 15 minutes. Send the stream in parts of 15 minutes or less.");
}

const watchUrl = (videoId, short) => (short ? `https://www.youtube.com/shorts/${videoId}` : `https://www.youtube.com/watch?v=${videoId}`);

/** `{ done }` when finished, the bytes YouTube has so far, or null when the upload is gone and has to start again. */
async function uploadState(uploadUrl, size) {
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Length": "0", "Content-Range": `bytes */${size}` },
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  if (!response) throw new PublishError("Couldn't reach YouTube. Trying again soon.", { retry: true });
  if (response.status === 200 || response.status === 201) return { done: await response.json().catch(() => null) };
  if (response.status === 308) {
    const range = response.headers.get("range")?.match(/bytes=\d+-(\d+)/);
    return { received: range ? Number(range[1]) + 1 : 0 };
  }
  if (response.status === 404 || response.status === 410) return null;
  throw new PublishError("YouTube didn't say how far the upload got. Trying again soon.", { retry: true });
}

const privacyOf = (chosen) => (["public", "unlisted", "private"].includes(chosen.privacy) ? chosen.privacy : "public");

/** For a post that uploads ahead (schedule.mjs), the moment YouTube makes it public; null to upload it as asked. */
function publishAtOf(post, delivery, wanted) {
  if (post.uploadAhead !== true || wanted !== "public") return null;
  const due = Date.parse(delivery?.due_at ?? "");
  return Number.isFinite(due) && due - Date.now() > SOONEST_PUBLISH_MS ? new Date(due).toISOString() : null;
}

/** False when it didn't take; the video is out either way, so this never fails the post. */
async function setThumbnail({ post, delivery, media, accessToken, videoId }) {
  const id = post.youtube?.thumbnail;
  if (typeof id !== "string" || !id) return true;
  try {
    const file = await media.postFile(delivery.user_id, id);
    if (!file || !file.type.startsWith("image/") || file.size > MAX_THUMBNAIL_BYTES) return false;
    const bytes = await media.bytes(file.key, 0, file.size - 1);
    const url = new URL(THUMBNAIL_URL);
    url.searchParams.set("videoId", videoId);
    url.searchParams.set("uploadType", "media");
    const response = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": file.type }, body: bytes, signal: AbortSignal.timeout(60_000) });
    return response.ok;
  } catch {
    return false;
  }
}

/** An upload YouTube has whole: it stays processing until YouTube has taken it in, since it may still turn it down. */
const uploadedVideo = (payload) => {
  const videoId = typeof payload?.id === "string" ? payload.id : "";
  if (!videoId) throw new PublishError("YouTube took the video but didn't say where it is. Check your channel before posting it again.");
  return { state: "processing", publishId: videoId };
};

/**
 * Sends the file from `offset` on as one request, read from storage as it goes, so no time is lost waiting
 * for YouTube to answer each piece. Resolves to YouTube's answer, or null when the request was cut off.
 */
async function streamRest({ uploadUrl, file, media, offset, contentType, uploaded }) {
  const stop = new AbortController();
  let timer;
  const waiting = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(), IDLE_MS);
  };
  let source;
  try {
    waiting();
    source = await media.stream(file.key, [offset, file.size - 1]);
    let read = offset;
    let reported = offset;
    const body = ReadableStream.from(
      (async function* () {
        for await (const chunk of source) {
          waiting();
          read += chunk.length;
          if (read - reported >= REPORT_BYTES) {
            reported = read;
            await uploaded?.(read / file.size);
          }
          yield chunk;
        }
      })(),
    );
    return await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Length": String(file.size - offset), "Content-Range": `bytes ${offset}-${file.size - 1}/${file.size}`, "Content-Type": contentType },
      body,
      duplex: "half",
      // Any other mode keeps a copy of every byte sent, to send again after a redirect. A 308 then throws, read below as cut off.
      redirect: "error",
      signal: stop.signal,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    source?.cancel().catch(() => {});
  }
}

export const youtube = {
  needsFile: true,

  /** About the memory an upload holds (pool.mjs). */
  holds: (files) => (files.some((file) => file.kind === "video") ? HOLDS : 0),

  /**
   * The upload's address is kept on the row as soon as YouTube gives it, so a try cut off partway carries on
   * with the same upload, and one whose last answer was lost finds the video already there, not sent twice.
   */
  async send({ post, session, files, media, delivery, progress, uploaded }) {
    const chosen = post.youtube ?? {};
    const short = chosen.short === true;
    const wanted = privacyOf(chosen);
    const known = delivery.publish_id ?? "";
    // An earlier try finished the upload: only check YouTube still has it.
    if (known && !known.startsWith("upload:") && (await videoStatus(session.accessToken, known))) return { state: "processing", publishId: known };
    const file = files.find((item) => item.kind === "video");
    if (!file) throw new PublishError("YouTube needs a video. Attach one to the post.");
    if (file.size > MAX_VIDEO_BYTES) throw new PublishError("That video is too large for YouTube, which takes up to 256 GB.");
    const contentType = file.type.startsWith("video/") ? file.type : "video/mp4";

    let uploadUrl = known.startsWith("upload:") ? known.slice("upload:".length) : "";
    let offset = 0;
    if (uploadUrl) {
      const state = await uploadState(uploadUrl, file.size);
      if (state?.done) return uploadedVideo(state.done);
      if (state) offset = state.received;
      else uploadUrl = "";
    }
    // A try that carries on says where from; one that starts again clears what an earlier upload said.
    if (offset || delivery.progress) await uploaded?.(offset / file.size);
    if (!uploadUrl) {
      const title = clip((chosen.title || post.title || "").trim(), 100);
      if (!title) throw new PublishError("Add a YouTube title to the post.");
      await mustTakeLong(post, session.accessToken);
      const tags = Array.isArray(chosen.tags) ? chosen.tags.filter((tag) => typeof tag === "string" && tag.trim()).map((tag) => tag.trim()).slice(0, 30) : [];
      const started = await startUpload(session.accessToken, {
        videoSize: file.size,
        contentType,
        title,
        description: clip(chosen.description || captionOf(post, "youtube"), 5000),
        tags,
        privacy: wanted,
        publishAt: publishAtOf(post, delivery, wanted),
        madeForKids: chosen.madeForKids === true,
        short,
      });
      // Only a start: nothing is on YouTube yet, so a busy answer is safe to try again.
      if (started.error) throw new PublishError(started.error, { retry: !!started.busy });
      uploadUrl = started.uploadUrl;
      await progress(`upload:${uploadUrl}`);
    }

    // Cut off partway, it carries on from what YouTube has, for as long as each go gets further.
    for (;;) {
      const response = await streamRest({ uploadUrl, file, media, offset, contentType, uploaded });
      if (response && response.status !== 308 && response.status < 500) {
        const payload = await response.json().catch(() => null);
        if (response.status !== 200 && response.status !== 201) throw new PublishError(explain(payload));
        return uploadedVideo(payload);
      }
      const state = await uploadState(uploadUrl, file.size);
      if (state?.done) return uploadedVideo(state.done);
      if (!state || state.received <= offset || state.received >= file.size) throw new PublishError("The upload to YouTube stopped. Carrying on soon.", { retry: true });
      offset = state.received;
    }
  },

  /**
   * Posted once YouTube has processed the video, so one it turns down (too long for an unverified channel,
   * say) fails with its reason. YouTube keeps a video private when the uploading app hasn't passed its review,
   * whatever was asked, so one that came back private unasked says so (note "private") rather than passing as posted.
   */
  async check({ post, session, delivery, media }) {
    const videoId = delivery.publish_id;
    const status = await videoStatus(session.accessToken, videoId);
    const waited = Date.now() - Date.parse(delivery.updated_at);
    if (!status && waited < MISSING_MS) return { state: "processing", publishId: videoId };
    if (status && status.uploadStatus !== "processed" && waited < PROCESSING_MS) return { state: "processing", publishId: videoId };
    if (!status) throw new PublishError("YouTube doesn't have the video. Check your channel before posting it again.");
    const chosen = post?.youtube ?? {};
    const wanted = privacyOf(chosen);
    // Private until its time on purpose, so never taken for a video YouTube kept private.
    const locked = wanted !== "private" && post?.uploadAhead !== true && status.privacyStatus === "private";
    const thumbnail = post ? await setThumbnail({ post, delivery, media, accessToken: session.accessToken, videoId }) : true;
    const note = locked ? "private" : thumbnail ? undefined : "thumbnail";
    return { state: "sent", publishId: videoId, url: watchUrl(videoId, chosen.short === true), ...(note ? { note } : {}) };
  },
};
