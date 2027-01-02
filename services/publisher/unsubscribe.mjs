// The List-Unsubscribe link mail apps put next to the sender (RFC 8058). Mail apps POST to it without
// signing in, so each link carries a MAC over the person and the kind of email, under a key from TOKEN_KEY.
// Only a POST turns emails off: link checkers and previews open the link with GET, which goes to the settings.

import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

export const UNSUBSCRIBE_PATH = "/api/publisher/unsubscribe";

/** What each kind of email turns off in user_data. */
export const KINDS = {
  posts: { post_alerts_enabled: false },
  clips: { clips_ready_email: "never" },
  notes: { founder_notes_enabled: false },
  vods: { vod_review_enabled: false },
  posted: { vod_posted_enabled: false },
  updates: { product_updates_enabled: false },
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function createUnsubscribe({ db, key, publicUrl = "https://plan.video", log = console }) {
  const site = publicUrl.replace(/\/+$/, "");
  const mac = Buffer.from(hkdfSync("sha256", Buffer.from(key || "", "base64"), Buffer.alloc(0), "plan.video unsubscribe", 32));
  const sign = (person, kind) => createHmac("sha256", mac).update(`${person}:${kind}`).digest().subarray(0, 16);
  const settings = `${site}/dashboard?dashboard=emails`;

  const link = (person, kind) => `${site}${UNSUBSCRIBE_PATH}?u=${person}&k=${kind}&s=${sign(person, kind).toString("base64url")}`;

  /** Who and what a link is for, or null when it wasn't made here. */
  function read(url) {
    const query = new URL(url, site).searchParams;
    const person = (query.get("u") ?? "").toLowerCase();
    const kind = query.get("k") ?? "";
    const given = Buffer.from(query.get("s") ?? "", "base64url");
    if (!UUID.test(person) || !Object.hasOwn(KINDS, kind) || given.length !== 16) return null;
    return timingSafeEqual(given, sign(person, kind)) ? { person, kind } : null;
  }

  return {
    link,
    /** The headers for an email of `kind` to `person`; none without a person. */
    headers(person, kind) {
      if (!person || !Object.hasOwn(KINDS, kind)) return undefined;
      return { "List-Unsubscribe": `<${link(person, kind)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
    },
    async handle(req, res) {
      req.resume?.();
      if (req.method === "GET" || req.method === "HEAD") {
        res.writeHead(303, { Location: settings, "Cache-Control": "no-store" });
        res.end();
        return;
      }
      if (req.method !== "POST") {
        res.writeHead(405, { Allow: "GET, POST" });
        res.end();
        return;
      }
      const found = read(req.url || "");
      if (!found) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("That unsubscribe link isn't valid.");
        return;
      }
      try {
        await db.upsert("user_data", { id: found.person, ...KINDS[found.kind] }, "id");
      } catch (error) {
        log.error("[publisher] unsubscribe failed", error instanceof Error ? error.message : error);
        res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("That didn't go through. Try again, or turn emails off in your settings.");
        return;
      }
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("You're unsubscribed.");
    },
  };
}
