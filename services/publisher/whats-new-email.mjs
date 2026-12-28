// The "What's new" email to everyone with an account, in the designed emails' look. Its pictures are served by
// the website from /email/whats-new (apps/web/public), so they follow PUBLIC_URL.

import { ADDRESS, BODY, EDGE, INK, MUTED, RAISED, button, capsule, email, escape, heading, lit, paragraph, picture, rows, signOff, spacer } from "./email-look.mjs";

/** The pictures' folder in /email/whats-new. Never draw over a folder once it's sent: Gmail keeps its own copy. */
const PICTURES = 1;

const FEATURES = [
  {
    pill: "Clip Studio",
    title: "Watch the whole stream",
    line: "Open a stream and it plays with its best moments marked on the timeline. Search what was said, press Clip last 30 s to keep what you just watched, and open any clip in the full editor.",
    image: "studio.jpg",
    alt: "Clip Studio with a Deadlock stream open, its best moments on the timeline and the clips it found",
    view: "clips",
  },
  {
    pill: "Video editor",
    title: "Edit like the big streamers",
    line: "Zooms, effects and transitions timed from popular streamers' clips, the 16 sound effects everyone knows, about 150 caption styles, and GIFs, memes and stickers. Press ⌘K to find any setting.",
    image: "edit.jpg",
    alt: "The plan.video editor with its caption styles open",
    view: "projects",
  },
  {
    pill: "New · VOD Studio",
    title: "Send your streams to YouTube",
    line: "Pick a Twitch stream and VOD Studio cuts it into YouTube videos: whole, by game, or every few hours. It finds the best moments, makes thumbnails from your own Photoshop files, and works while you're still live.",
    image: "vods.jpg",
    alt: "VOD Studio, turning Twitch streams into YouTube videos",
    view: "vods",
  },
];

const MORE = [
  ["The Assistant edits for you", "Say “cut the long pauses” under the editor's preview. Undo takes it all back."],
  ["Analytics that say what to do next", "Your best posts against your usual, and up to three things to try."],
  ["One Library", "Videos, music, saved captions and post templates, sorted into folders."],
  ["Emote Maker", "Turn a clip into an animated emote for Twitch, 7TV or BTTV, from Home."],
  ["Instagram trial reels", "Show a reel to people who don't follow you yet, before your followers see it."],
];

/** A reward for reading this far: a Stripe promotion code, first paid plan only, typed in at checkout. */
const OFFER = { code: "NEWYEAR30", line: "Type it in at checkout, on any paid plan. It ends on 11 January." };

const offer = (images, href) => `${capsule("For reading this far")}${spacer(20)}${picture(`${images}/offer.jpg`, "30% off your first month", href)}${spacer(28)}
            <tr>
              <td align="center" style="padding:0;">
                <table class="gmail-edge" role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="background-color:${EDGE};border-radius:999px;border-collapse:separate;"><tr><td style="padding:1px;">
                <table class="gmail-raised" role="presentation" cellpadding="0" cellspacing="0" border="0" style="background-color:${RAISED};border-radius:999px;border-collapse:separate;"><tr>
                  <td style="padding:13px 30px;font-size:24px;line-height:30px;font-weight:600;letter-spacing:0.12em;color:${INK};">${lit(escape(OFFER.code))}</td>
                </tr></table></td></tr></table>
              </td>
            </tr>${spacer(14)}
            <tr>
              <td class="pad" style="padding:0 64px;text-align:center;font-size:15px;line-height:23px;color:${BODY};">${lit(escape(OFFER.line))}</td>
            </tr>${spacer(26)}${button(href, "Pick a plan")}`;

const section = (item, images, link) => `${capsule(item.pill)}
            <tr>
              <td class="pad" style="padding:16px 40px 0 40px;text-align:center;font-size:25px;line-height:31px;font-weight:500;letter-spacing:-0.03em;color:${INK};">${lit(escape(item.title))}</td>
            </tr>
            <tr>
              <td class="pad" style="padding:8px 56px 0 56px;text-align:center;font-size:16px;line-height:25px;color:${BODY};">${lit(escape(item.line))}</td>
            </tr>${spacer(26)}${picture(`${images}/${item.image}`, item.alt, link(`/dashboard?dashboard=${item.view}`))}`;

export function composeWhatsNew({ publicUrl = "https://plan.video" } = {}) {
  const site = publicUrl.replace(/\/+$/, "");
  const images = `${site}/email/whats-new/${PICTURES}`;
  const link = (path) => `${site}${path}${path.includes("?") ? "&" : "?"}utm_source=email&utm_campaign=whats-new`;
  const dashboard = link("/dashboard");
  const changelog = link("/changelog");
  const billing = link("/dashboard?dashboard=billing");
  const settings = `${site}/dashboard?dashboard=emails`;
  const subject = "plan.video got a big update (and a gift for you)";
  const intro = "A lot changed this month, so here's the short version: three big things worth opening plan.video for, and a few smaller ones. They're all in your account already.";
  const reply = "Something you'd like next, or something that doesn't work? Just reply. I read every one.";

  const more = ([title, line]) => [
    ["", "", lit(`<div style="font-size:16px;line-height:23px;font-weight:500;letter-spacing:-0.01em;color:${INK};">${escape(title)}</div><div style="padding-top:3px;font-size:15px;line-height:22px;color:${BODY};">${escape(line)}</div>`)],
  ];

  const html = email({
    subject,
    preview: "Send streams to YouTube, a new Clip Studio, and edits like the big streamers. Your code is at the end.",
    links: [["What's new", `${site}/changelog`], ["Docs", `${site}/docs`], ["Support", `${site}/support`], ["Unsubscribe", settings]],
    footer: "You got this email because Product updates are on in your plan.video settings.",
    body: `${picture(`${images}/hero.jpg`, "Everything new for your streams.", dashboard)}${spacer(24)}${heading("What's new in plan.video.", "December, in two minutes.")}${spacer(16)}${paragraph(intro)}${spacer(30)}${button(dashboard, "Open plan.video")}${spacer(80)}${FEATURES.map((item) => section(item, images, link)).join(spacer(72))}${spacer(80)}${heading("And a few more.")}${spacer(32)}${rows(MORE, more)}${spacer(36)}
            <tr>
              <td class="pad" style="padding:0 64px;text-align:center;font-size:17px;line-height:27px;color:${BODY};">${lit(`Every update, day by day, is on <a href="${escape(changelog)}" target="_blank" style="color:${INK};font-weight:500;text-decoration:underline;">What's new</a>.`)}</td>
            </tr>${spacer(72)}${offer(images, billing)}${spacer(72)}${paragraph(reply)}${spacer(28)}${signOff(images, "Cihan Kat", `Founder, plan.video · <a href="https://x.com/lightaims" target="_blank" style="color:${MUTED};text-decoration:underline;">@lightaims</a> on X`)}`,
  });

  const text = [
    "What's new in plan.video",
    "",
    intro,
    "",
    ...FEATURES.flatMap((item) => [`${item.pill}: ${item.title}`, item.line, ""]),
    "And a few more:",
    ...MORE.map(([title, line]) => `- ${title}: ${line}`),
    "",
    `Open plan.video: ${dashboard}`,
    `Every update, day by day: ${changelog}`,
    "",
    `For reading this far: 30% off your first month with the code ${OFFER.code}. ${OFFER.line}`,
    `Pick a plan: ${billing}`,
    "",
    reply,
    "",
    "Cihan Kat",
    "Founder, plan.video · @lightaims on X",
    "",
    "You got this email because Product updates are on in your plan.video settings.",
    `Unsubscribe or choose which emails you get: ${settings}`,
    ADDRESS,
  ].join("\n");

  return { subject, html, text };
}
