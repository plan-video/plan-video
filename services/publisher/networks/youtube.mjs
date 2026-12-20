import { UNVERIFIED_SECONDS, clip, explain, failureText, longUploadsFor, startUpload } from "../../youtube/handler.mjs";

import { PublishError } from "../errors.mjs";
import { captionOf } from "./text.mjs";

const CHUNK = 8 * 1024 * 1024;
/** How often a long upload says how far it's got, for the dashboard: one small write each time. */
const REPORT_BYTES = 256 * 1024 * 1024;
/** YouTube's own limit. Sent a piece at a time, so a whole stream's recording holds no more memory than a short. */
const MAX_VIDEO_BYTES = 256 * 1024 ** 3;
/** YouTube's limit for a custom thumbnail. */
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
/** YouTube refuses a publishAt too close to now, so a video due sooner goes up as asked. */
const SOONEST_PUBLISH_MS = 15 * 60_000;
const THUMBNAIL_URL = "https://www.googleapis.com/upload/youtube/v3/thumbnails/set";

async function videoState(accessToken, videoId) {
  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.searchParams.set("part", "status");
  url.searchParams.set("id", videoId);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!response) throw new PublishError("Couldn't reach YouTube. Trying again soon.", { retry: true });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new PublishError(explain(payload), { retry: response.status >= 500 });
  const status = payload?.items?.[0]?.status;
  if (!status) return "missing";
  if (["failed", "rejected", "deleted"].includes(status.uploadStatus)) throw new PublishError(failureText(status));
  return "ready";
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

/**
 * YouTube keeps a video private when the uploading app hasn't passed its review, whatever was asked, so
 * one that came back private unasked says so (note "private") rather than passing as posted.
 */
const finished = (payload, short, wanted, ahead = false) => {
  const videoId = typeof payload?.id === "string" ? payload.id : "";
  if (!videoId) throw new PublishError("YouTube took the video but didn't say where it is. Check your channel before posting it again.");
  const locked = wanted !== "private" && !ahead && payload?.status?.privacyStatus === "private";
  return { state: "sent", publishId: videoId, url: watchUrl(videoId, short), ...(locked ? { note: "private" } : {}) };
};

export const youtube = {
  needsFile: true,

  /** About the memory an upload holds (pool.mjs): a piece of the video at a time, read whole and sent as a copy. */
  holds: (files) => (files.some((file) => file.kind === "video") ? 2 * CHUNK : 0),

  /**
   * The upload's address is kept on the row as soon as YouTube gives it, so a try cut off partway carries on
   * with the same upload, and one whose last answer was lost finds the video already there, not sent twice.
   */
  async send({ post, session, files, media, delivery, progress, uploaded, fresh }) {
    const chosen = post.youtube ?? {};
    const short = chosen.short === true;
    const wanted = privacyOf(chosen);
    const known = delivery.publish_id ?? "";
    // The video is out once YouTube has it; a thumbnail after a long upload asks for a newer sign-in.
    const done = async (result) => {
      if (!chosen.thumbnail) return result;
      const accessToken = fresh ? ((await fresh().catch(() => null))?.accessToken ?? session.accessToken) : session.accessToken;
      return (await setThumbnail({ post, delivery, media, accessToken, videoId: result.publishId })) ? result : { ...result, note: "thumbnail" };
    };
    // An earlier try finished the upload: only check YouTube still has it.
    if (known && !known.startsWith("upload:") && (await videoState(session.accessToken, known)) === "ready") {
      return done({ state: "sent", publishId: known, url: watchUrl(known, short) });
    }
    const file = files.find((item) => item.kind === "video");
    if (!file) throw new PublishError("YouTube needs a video. Attach one to the post.");
    if (file.size > MAX_VIDEO_BYTES) throw new PublishError("That video is too large for YouTube, which takes up to 256 GB.");
    const contentType = file.type.startsWith("video/") ? file.type : "video/mp4";
    // Private until its time on purpose, so never taken for a video YouTube kept private.
    const ahead = post.uploadAhead === true;
    const end = (payload) => done(finished(payload, short, wanted, ahead));

    let uploadUrl = known.startsWith("upload:") ? known.slice("upload:".length) : "";
    let offset = 0;
    if (uploadUrl) {
      const state = await uploadState(uploadUrl, file.size);
      if (state?.done) return end(state.done);
      if (state) offset = state.received;
      else uploadUrl = "";
    }
    // A try that carries on says where from; one that starts again clears what an earlier upload said.
    if (offset || delivery.progress) await uploaded?.(offset / file.size);
    let reported = offset;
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

    while (offset < file.size) {
      const last = Math.min(offset + CHUNK, file.size);
      const bytes = await media.bytes(file.key, offset, last - 1);
      const response = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Length": String(bytes.length), "Content-Range": `bytes ${offset}-${last - 1}/${file.size}`, "Content-Type": contentType },
        body: bytes,
        signal: AbortSignal.timeout(120_000),
      }).catch(() => null);
      // The next try asks YouTube how far it got, so a lost answer costs nothing.
      if (!response) throw new PublishError("The upload to YouTube stopped. Carrying on soon.", { retry: true });
      if (response.status === 308) {
        const range = response.headers.get("range")?.match(/bytes=\d+-(\d+)/);
        const received = range ? Number(range[1]) + 1 : last;
        if (received <= offset) throw new PublishError("YouTube didn't confirm the upload. Carrying on soon.", { retry: true });
        offset = received;
        if (offset - reported >= REPORT_BYTES) {
          reported = offset;
          await uploaded?.(offset / file.size);
        }
        continue;
      }
      const payload = await response.json().catch(() => null);
      if (response.status !== 200 && response.status !== 201) throw new PublishError(explain(payload), { retry: response.status >= 500 });
      return end(payload);
    }
    const state = await uploadState(uploadUrl, file.size);
    if (state?.done) return end(state.done);
    throw new PublishError("YouTube didn't finish the upload. Carrying on soon.", { retry: true });
  },
};
