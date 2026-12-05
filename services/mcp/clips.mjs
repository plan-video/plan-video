/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// find_clips: services/clips scans the stream with the connector's own token, so Clip Studio's allowance counts
// as it does in the app. A scan outlives the call: asking again with the same link joins it, and once it's done
// the person's next plan.video page saves its clips to Clip Studio.

/** Under the time agents give a call; the scan carries on after. */
const WAIT_MS = 50_000;

const STEPS = {
  waiting: "Waiting for a free spot",
  listening: "Listening to the stream and reading its chat",
  transcribing: "Hearing what was said",
  picking: "Picking the best moments",
};

function clock(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const h = Math.floor(whole / 3600);
  const m = String(Math.floor((whole % 3600) / 60)).padStart(2, "0");
  const s = String(whole % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

const sourceOf = (id) => (id.startsWith("kick:") ? "kick" : id.startsWith("yt:") ? "youtube" : "twitch");

function streamOf(video) {
  return {
    id: video.id,
    title: video.title,
    channel: video.channel,
    source: video.source ?? sourceOf(video.id),
    seconds: Math.round(video.seconds),
    game: video.game ?? "",
  };
}

function stepOf(line) {
  const said = STEPS[line?.step];
  if (!said) return undefined;
  if (line.step === "waiting" && line.ahead > 0) return `${said}: ${line.ahead} ahead`;
  if (line.step === "transcribing" && line.total > 0) return `${said}: ${line.done} of ${line.total} stretches`;
  return said;
}

function found(result) {
  return {
    status: "done",
    stream: streamOf(result.video),
    clips: (result.moments ?? []).map((moment) => ({
      title: moment.title,
      at: clock(moment.start),
      seconds: Math.round((moment.end - moment.start) * 10) / 10,
      ...(typeof moment.score === "number" ? { virality: Math.round(moment.score) } : {}),
      caption: moment.caption,
      ...(moment.reason ? { reason: moment.reason } : {}),
    })),
    ...(result.note ? { note: result.note } : {}),
  };
}

/** `{ text, error }`, as the posting tools answer. */
export async function findClips(args, { clipsUrl, token, forwardedFor, fetch: fetchImpl = fetch, waitMs = WAIT_MS }) {
  const link = typeof args?.link === "string" ? args.link.trim().slice(0, 500) : "";
  if (!link) return { text: "Pass the link to a past broadcast on Twitch, Kick or YouTube, or a channel's link.", error: true };

  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), waitMs);
  let video = null;
  let step;
  try {
    let response;
    try {
      response = await fetchImpl(`${clipsUrl}/api/clips/scan`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(forwardedFor ? { "X-Forwarded-For": forwardedFor } : {}) },
        body: JSON.stringify({ link }),
        signal: stop.signal,
      });
    } catch {
      return { text: stop.signal.aborted ? "Clip Studio didn't answer in time. Try again in a minute." : "Clip Studio can't be reached right now. Try again in a minute.", error: true };
    }
    if (!response.ok || !response.body) {
      const body = await response.json().catch(() => null);
      return { text: typeof body?.error === "string" && body.error ? body.error : "Clip Studio couldn't find clips in that stream.", error: true };
    }

    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffered = "";
    for (;;) {
      let chunk;
      try {
        chunk = await reader.read();
      } catch {
        break;
      }
      if (chunk.done) break;
      buffered += chunk.value;
      let newline;
      while ((newline = buffered.indexOf("\n")) !== -1) {
        const text = buffered.slice(0, newline);
        buffered = buffered.slice(newline + 1);
        if (!text.trim()) continue;
        let line;
        try {
          line = JSON.parse(text);
        } catch {
          continue;
        }
        if (line.type === "video") video = line.video;
        else if (line.type === "step") step = stepOf(line) ?? step;
        else if (line.type === "error") return { text: line.error || "Clip Studio couldn't find clips in that stream.", error: true };
        else if (line.type === "done") return { text: JSON.stringify(found(line)), error: false };
      }
    }
    if (!stop.signal.aborted) return { text: "Clip Studio stopped answering. Call find_clips again with the same link to see where it is.", error: true };
    return { text: JSON.stringify({ status: "running", ...(step ? { step } : {}), ...(video ? { stream: streamOf(video) } : {}), clips: [] }), error: false };
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}
