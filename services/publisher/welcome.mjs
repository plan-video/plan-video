// The welcome email, sent once after someone's first sign-in, through Resend. Its pictures are served by the
// website from /email/welcome (apps/web/public), so they follow PUBLIC_URL.

import { ADDRESS, BODY, INK, MUTED, button, capsule, email, escape, heading, lit, paragraph, picture, signOff, spacer } from "./email-look.mjs";
import { createOnceEmails } from "./once-emails.mjs";

const DAY = 24 * 60 * 60_000;
/** Accounts made longer ago than this get no welcome, so turning it on doesn't email everyone who signed up before. */
export const WITHIN_MS = 2 * DAY;
/**
 * The pictures' folder in /email/welcome. A changed picture goes in a new folder: Gmail keeps its own copy of each
 * address, and emails already sent still load the old ones.
 */
const PICTURES = 5;

const HERO_ALT = "Turn your streams into viral clips.";

const STEPS = [
  {
    pill: "Step 1",
    title: "Paste a stream link",
    line: "A Twitch, Kick or YouTube link, or upload a video of your own. Long streams are fine.",
    image: "link.jpg",
    alt: "Clip Studio's link box with a Twitch stream link pasted in",
  },
  {
    pill: "Step 2",
    title: "Get your best moments",
    line: "It listens to what was said and watches what chat did, then scores every moment so the best come first.",
    image: "moments.jpg",
    alt: "Clip Studio with a stream open and the clips it found, each with its score",
  },
  {
    pill: "Step 3",
    title: "Post them everywhere",
    line: "Each clip comes framed for phones, with your facecam and captions. Change the layout if you like, then schedule it to TikTok, Shorts, Reels and more.",
    image: "ready.jpg",
    alt: "Three finished clips over the networks they can go to",
  },
];

const SCHEDULER = {
  pill: "Scheduler",
  title: "Plan every post on one calendar",
  line: "Connect YouTube, TikTok, Instagram, X and four more. Write a post once, then pick a time or let Auto-schedule fill your week.",
  image: "calendar.jpg",
  alt: "A month of scheduled posts on the plan.video calendar",
};

const EDITOR = {
  pill: "Video editor",
  title: "Edit in your browser",
  line: "Cut clips, add captions and effects, then schedule straight from the editor. Nothing to install.",
  image: "edit.jpg",
  alt: "The plan.video video editor",
};

const section = (item, images) => `${capsule(item.pill)}
            <tr>
              <td class="pad" style="padding:16px 40px 0 40px;text-align:center;font-size:25px;line-height:31px;font-weight:500;letter-spacing:-0.03em;color:${INK};">${lit(escape(item.title))}</td>
            </tr>
            <tr>
              <td class="pad" style="padding:8px 56px 0 56px;text-align:center;font-size:16px;line-height:25px;color:${BODY};">${lit(item.html ?? escape(item.line))}</td>
            </tr>${item.image ? spacer(26) + picture(`${images}/${item.image}`, item.alt) : ""}`;

export function composeWelcome({ publicUrl = "https://plan.video" } = {}) {
  const site = publicUrl.replace(/\/+$/, "");
  const images = `${site}/email/welcome/${PICTURES}`;
  const dashboard = `${site}/dashboard`;
  const mcp = `${site}/mcp`;
  const clips = `${dashboard}?dashboard=clips`;
  const mcpLabel = mcp.replace(/^https?:\/\//, "");
  const settings = `${dashboard}?dashboard=emails`;
  const subject = "Welcome to plan.video";
  const intro = "Thanks for joining. plan.video is built to stay simple: give it a stream, and it finds your best moments, turns them into clips for phones and posts them everywhere you post, right on time. Here's how to get your first ones.";
  const agentsLine = `Use Claude, Codex or Cursor? Connect it at ${mcpLabel} and ask it to plan your week. It schedules the posts on your calendar.`;
  const agents = {
    pill: "AI agents",
    title: "Let your AI post for you",
    html: `Use Claude, Codex or Cursor? Connect it at <a href="${escape(mcp)}" target="_blank" style="color:${INK};font-weight:500;text-decoration:underline;">${escape(mcpLabel)}</a> and ask it to plan your week. It schedules the posts on your calendar.`,
  };

  const html = email({
    subject,
    preview: "Your first clips, in three steps. It takes a couple of minutes.",
    links: [["Docs", `${site}/docs`], ["Support", `${site}/support`], ["What's new", `${site}/changelog`], ["Unsubscribe", settings]],
    footer: "You got this email because you created a plan.video account.",
    body: `${picture(`${images}/hero.jpg`, HERO_ALT, clips)}${spacer(24)}${heading("Welcome to plan.video.")}${spacer(16)}${paragraph(intro)}${spacer(30)}${button(clips, "Make your first clips")}${spacer(80)}${heading("Your first clips.", "A couple of minutes.")}${spacer(40)}${STEPS.map((step) => section(step, images)).join(spacer(64))}${spacer(44)}${button(clips, "Make your first clips")}${spacer(80)}${heading("More than clips.", "Three more things to try.")}${spacer(40)}${[SCHEDULER, EDITOR, agents].map((item) => section(item, images)).join(spacer(64))}${spacer(72)}${paragraph("If anything's unclear, just reply to this email. I read every one.")}${spacer(28)}${signOff(images, "Cihan Kat", `Founder, plan.video · <a href="https://x.com/lightaims" target="_blank" style="color:${MUTED};text-decoration:underline;">@lightaims</a> on X`)}`,
  });

  const text = [
    subject,
    "",
    intro,
    "",
    ...STEPS.flatMap((step) => [`${step.pill}: ${step.title}`, step.line, ""]),
    `Make your first clips: ${clips}`,
    "",
    `${SCHEDULER.title}: ${SCHEDULER.line}`,
    "",
    `${EDITOR.title}: ${EDITOR.line}`,
    "",
    `Let your AI post for you: ${agentsLine}`,
    "",
    "If anything's unclear, just reply to this email. I read every one.",
    "",
    "Cihan Kat",
    "Founder, plan.video · @lightaims on X",
    "",
    "You got this email because you created a plan.video account.",
    `Unsubscribe or choose which emails you get: ${settings}`,
    ADDRESS,
  ].join("\n");

  return { subject, html, text };
}

export function createWelcomes({ db, mailer, unsubscribe, publicUrl = "https://plan.video", now = () => Date.now(), log = console }) {
  const email = composeWelcome({ publicUrl });
  return createOnceEmails({
    db,
    mailer,
    name: "welcome",
    table: "welcome_emails",
    due: ({ now: at, max_attempts, size }) => db.rpc("publisher_welcomes_due", { since: new Date(at - WITHIN_MS).toISOString(), max_attempts, size }),
    compose: () => email,
    headers: (person) => unsubscribe?.headers(person.user_id, "notes"),
    now,
    log,
  });
}
