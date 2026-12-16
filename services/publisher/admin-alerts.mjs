// Emails the people in public.admins when the admin page would show something red (a network failing or late, the publisher's
// own problems, failed checkouts), and once more when it's gone. Limits filling up stay on the page; the server being down is
// services/monitor's to report, since this runs inside the publisher.

import { createHash } from "node:crypto";

/** A problem that came back this soon after its email isn't emailed again, so one that comes and goes doesn't fill the inbox. */
export const QUIET_MS = 6 * 60 * 60_000;

const NAMES = { tiktok: "TikTok", youtube: "YouTube", bluesky: "Bluesky", linkedin: "LinkedIn", x: "X", instagram: "Instagram", facebook: "Facebook", threads: "Threads", pinterest: "Pinterest" };
const posts = (count) => (count === 1 ? "1 post" : `${count} posts`);

/** The red lines of the admin page, from admin_usage_report's deliveries (with refused_day), the conversion report and the publisher's health. */
export function findProblems({ deliveries = [], conversion = null, health = [] }) {
  const found = [];
  // Counts change while a problem goes on, so they're left out of its key.
  for (const problem of health) found.push({ key: `publisher:${problem.replace(/\d+/g, "#")}`, text: `Publisher: ${problem}` });
  const checkouts = Number(conversion?.checkout_failures_week ?? 0);
  if (checkouts) {
    const last = conversion?.checkout_failure_last?.message;
    found.push({ key: "checkout", text: `Checkout: ${checkouts === 1 ? "1 failed" : `${checkouts} failed`} in the last 7 days${last ? `. Last: ${last}` : ""}` });
  }
  for (const row of deliveries) {
    const name = NAMES[row.platform] ?? row.platform;
    const overdue = Number(row.overdue ?? 0);
    if (overdue) found.push({ key: `late:${row.platform}`, text: `${name}: ${posts(overdue)} ${overdue === 1 ? "is" : "are"} over 15 minutes late` });
    // A plan's limit turning a post down is the plan working, not the network failing.
    const failed = Math.max(0, Number(row.failed_day ?? 0) - Number(row.refused_day ?? 0));
    const sent = Number(row.sent_day ?? 0);
    if (failed && failed >= sent) found.push({ key: `failing:${row.platform}`, text: `${name}: ${posts(failed)} failed and ${sent} went out in 24 hours` });
  }
  return found;
}

const escape = (text) => String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

export function compose({ fresh = [], fixed = [], ongoing = [] }, publicUrl = "https://plan.video") {
  const link = `${publicUrl.replace(/\/+$/, "")}/dashboard?dashboard=admin`;
  const subject = fresh.length
    ? `plan.video: ${fresh.length === 1 ? clip(fresh[0].text, 90) : `${fresh.length} things are wrong`}`
    : `plan.video fixed: ${fixed.length === 1 ? clip(fixed[0].text, 80) : `${fixed.length} problems`}`;
  const groups = [
    [fresh.length === 1 ? "Something's wrong:" : "Some things are wrong:", fresh],
    ["No longer happening:", fixed],
    ["Still going on:", ongoing],
  ].filter(([, items]) => items.length);
  const text = [
    ...groups.flatMap(([title, items]) => [title, ...items.map((item) => `- ${item.text}`), ""]),
    `The admin page: ${link}`,
    "",
    "You get this because you're an admin of plan.video. A problem is emailed when it starts and again when it's gone.",
  ].join("\n");
  const html = `<!doctype html>
<html lang="en"><body style="margin:0;padding:24px;font-family:${FONT};font-size:15px;line-height:22px;color:#171717;">
${groups.map(([title, items]) => `<p style="margin:0 0 6px;font-weight:600;">${escape(title)}</p><ul style="margin:0 0 18px;padding-left:20px;">${items.map((item) => `<li>${escape(item.text)}</li>`).join("")}</ul>`).join("\n")}
<p style="margin:0 0 18px;"><a href="${escape(link)}" target="_blank" style="color:#2563eb;">Open the admin page</a></p>
<p style="margin:0;font-size:13px;color:#737373;">You get this because you're an admin of plan.video. A problem is emailed when it starts and again when it's gone.</p>
</body></html>`;
  return { subject, text, html };
}

/** `problems` reads the current red lines; `recipients` the admins' addresses. `check` runs every few minutes. */
export function createAdminAlerts({ problems, recipients, mailer, publicUrl, now = () => Date.now(), log = console }) {
  // Problems emailed and not yet seen gone, and when each was last emailed. In memory: a restart emails what's still wrong once more.
  const open = new Map();
  const emailed = new Map();

  async function email(parts, kind) {
    const to = await recipients();
    if (!to.length) return false;
    const message = compose(parts, publicUrl);
    const keys = [...parts.fresh, ...parts.fixed].map((item) => item.key).sort().join("|");
    let delivered = false;
    for (const address of to) {
      const key = createHash("sha256").update(`${kind}|${keys}|${address}|${Math.floor(now() / QUIET_MS)}`).digest("hex").slice(0, 40);
      if ((await mailer.send({ to: address, ...message, key: `admin-alert-${key}` })) === "sent") delivered = true;
    }
    return delivered;
  }

  async function check() {
    const found = await problems();
    const present = new Set(found.map((item) => item.key));
    const at = now();
    const fixed = [...open.values()].filter((item) => !present.has(item.key));
    const fresh = found.filter((item) => !open.has(item.key) && !(at - (emailed.get(item.key) ?? -Infinity) < QUIET_MS));
    const ongoing = found.filter((item) => open.has(item.key));
    for (const item of ongoing) open.set(item.key, item);
    if (fresh.length && (await email({ fresh, fixed, ongoing }, "wrong"))) {
      for (const item of fresh) {
        open.set(item.key, item);
        emailed.set(item.key, at);
      }
      for (const item of fixed) open.delete(item.key);
      return;
    }
    if (!fresh.length && fixed.length && (await email({ fresh: [], fixed, ongoing }, "fixed"))) {
      for (const item of fixed) open.delete(item.key);
    }
  }

  return {
    check: () => check().catch((error) => log.error("[publisher] checking for admin alerts failed", error instanceof Error ? error.message : error)),
  };
}
