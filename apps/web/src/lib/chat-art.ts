/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Chat messages and comments drawn the way each app draws them, onto one canvas, so the preview is the PNG.

import { drawText, emojiReady } from "@plan.video/runtime";

import geistUrl from "@/assets/fonts/Geist-Variable-Latin.woff2?url";
import inter3Url from "@/assets/fonts/Inter3-Variable-Latin.woff2?url";
import publicSansUrl from "@/assets/fonts/PublicSans-Variable-Latin.woff2?url";
import robotoUrl from "@/assets/fonts/Roboto-Variable-Latin.woff2?url";
import tiktokSansUrl from "@/assets/fonts/TikTokSans-Variable-Latin.woff2?url";
import { intlLocale, msg, t } from "@/lib/i18n";
import { TIKTOK_BADGES, TWITCH_BADGES, TWITCH_COLORS, renderChatMessage, svgUrl, words, wrapTokens, type ChatToken } from "@/lib/live-chat";

import type { ChatLook } from "./chat-looks";

export type { ChatLook };
export type ChatTheme = "dark" | "light";
export type ChatBackground = "box" | "bubbles" | "none";

export type ChatLine = {
  id: string;
  name: string;
  /** X shows a display name and an @handle; everywhere else the name is all there is. */
  handle: string;
  text: string;
  /** The name's colour in Twitch and Kick chat. */
  color: string;
  /** Badge ids, or the data URLs of your own; each look draws the ones it has. */
  badges: string[];
  /** A data URL; without one, the first letter on a colour. */
  avatar?: string;
  verified: boolean;
  /** The video's own creator: a pill on YouTube, a label on TikTok. */
  creator: boolean;
  time: string;
  likes: string;
  replies: string;
  reposts: string;
  views: string;
  /** Liked by the video's creator (YouTube, TikTok). */
  hearted: boolean;
  pinned: boolean;
  /** You liked it: a filled heart. */
  liked: boolean;
  /** Answers the line above it: indented under it in comments, a reply bar on Discord. */
  reply: boolean;
};

let made = 0;

export const blankLine = (fields: Partial<ChatLine>): ChatLine => ({
  id: `line-${Date.now().toString(36)}-${(made++).toString(36)}`,
  name: "",
  handle: "",
  text: "",
  color: "#1E90FF",
  badges: [],
  verified: false,
  creator: false,
  time: "",
  likes: "",
  replies: "",
  reposts: "",
  views: "",
  hearted: false,
  pinned: false,
  liked: false,
  reply: false,
  ...fields,
});

export type ChatSettings = { look: ChatLook; theme: ChatTheme; background: ChatBackground; width: number };

export type LookInfo = {
  id: ChatLook;
  kind: "chat" | "comments";
  site: "twitch" | "kick" | "youtube" | "tiktok" | "discord" | "instagram" | "x";
  name: string;
  width: number;
  themes: ChatTheme[];
  backgrounds: ChatBackground[];
};

const CHAT_BACKGROUNDS: ChatBackground[] = ["box", "bubbles", "none"];
const BOTH: ChatTheme[] = ["dark", "light"];

export const LOOKS: LookInfo[] = [
  { id: "twitch", kind: "chat", site: "twitch", name: msg("Twitch chat"), width: 340, themes: BOTH, backgrounds: CHAT_BACKGROUNDS },
  { id: "kick", kind: "chat", site: "kick", name: msg("Kick chat"), width: 340, themes: ["dark"], backgrounds: CHAT_BACKGROUNDS },
  { id: "youtube-chat", kind: "chat", site: "youtube", name: msg("YouTube live chat"), width: 360, themes: BOTH, backgrounds: CHAT_BACKGROUNDS },
  { id: "tiktok-live", kind: "chat", site: "tiktok", name: msg("TikTok LIVE"), width: 300, themes: ["dark"], backgrounds: ["bubbles", "none"] },
  { id: "discord", kind: "chat", site: "discord", name: msg("Discord messages"), width: 440, themes: BOTH, backgrounds: ["box", "none"] },
  { id: "youtube", kind: "comments", site: "youtube", name: msg("YouTube comments"), width: 560, themes: BOTH, backgrounds: [] },
  { id: "tiktok", kind: "comments", site: "tiktok", name: msg("TikTok comments"), width: 420, themes: BOTH, backgrounds: [] },
  { id: "instagram", kind: "comments", site: "instagram", name: msg("Instagram comments"), width: 420, themes: BOTH, backgrounds: [] },
  { id: "x", kind: "comments", site: "x", name: msg("X replies"), width: 560, themes: BOTH, backgrounds: [] },
];

export const lookInfo = (id: ChatLook): LookInfo => LOOKS.find((look) => look.id === id)!;

/** Looks where a line can answer the one above it. */
export const canReply = (look: ChatLook): boolean => look === "discord" || lookInfo(look).kind === "comments";

/** A bare count gets the network's own wording; anything else is drawn as typed. */
export function repliesText(look: ChatLook, replies: string): string {
  if (!/^\d[\d.,]*\s?[KkMmBb]?\+?$/.test(replies)) return replies;
  if (look === "youtube") return t("{count} replies", { count: replies });
  if (look === "tiktok") return t("View {count} replies", { count: replies });
  return t("View {count} more replies", { count: replies });
}

type CountKey = "time" | "likes" | "replies" | "reposts" | "views";
type FlagKey = "verified" | "creator" | "pinned" | "hearted" | "liked";

/** The numbers under a comment. Labels are `msg` ids. */
export function countFields(look: ChatLook): { key: CountKey; label: string; placeholder: string }[] {
  const time = { key: "time" as const, label: msg("Time"), placeholder: "2h" };
  const likes = { key: "likes" as const, label: msg("Likes"), placeholder: "12K" };
  if (look === "x") return [time, { key: "replies", label: msg("Replies"), placeholder: "48" }, { key: "reposts", label: msg("Reposts"), placeholder: "310" }, likes, { key: "views", label: msg("Views"), placeholder: "96K" }];
  return [time, likes];
}

export function flagFields(look: ChatLook, replying: boolean): { key: FlagKey; label: string }[] {
  const verified = { key: "verified" as const, label: msg("Verified") };
  if (look === "youtube") return [verified, { key: "creator", label: msg("Creator") }, ...(replying ? [] : [{ key: "pinned" as const, label: msg("Pinned") }]), { key: "hearted", label: msg("Creator's heart") }];
  if (look === "tiktok") return [verified, { key: "creator", label: msg("Creator") }, { key: "hearted", label: msg("Liked by creator") }, { key: "liked", label: msg("You liked it") }];
  return [verified, { key: "liked", label: msg("You liked it") }];
}

/** Twitch and Kick show no pictures. */
export const hasAvatar = (look: ChatLook): boolean => look !== "twitch" && look !== "kick";

export type BadgeChoice = { id: string; label: string; url: string; params?: Record<string, number> };

const kickFiles = import.meta.glob<string>("../assets/images/chat-badges/kick-*.svg", { eager: true, query: "?url", import: "default" });
const kick = (id: string, label: string): BadgeChoice => ({ id, label, url: kickFiles[`../assets/images/chat-badges/kick-${id}.svg`]! });

/** In the order Kick draws them. */
const KICK_BADGES: BadgeChoice[] = [
  kick("staff", msg("Staff")),
  kick("broadcaster", msg("Broadcaster")),
  kick("moderator", msg("Moderator")),
  kick("vip", msg("VIP")),
  kick("og", msg("OG")),
  kick("subscriber", msg("Subscriber")),
  kick("founder", msg("Founder")),
  kick("sidekick", msg("Sidekick")),
  kick("verified", msg("Verified")),
];

// YouTube's own icons, from youtube.com (2025–26 design).
const YT = {
  like: "m7.748.854.779.13a3 3 0 012.44 3.588L10.5 6.75h3.046a2.748 2.748 0 012.204 4.387l.015.066A2.862 2.862 0 0115 13.874v.033c0 .227-.037.452-.109.668l-.08.21a2.815 2.815 0 01-2.59 1.715H9.516l-.294-.005a9.002 9.002 0 01-3.918-1.041l-.256-.142-.204-.116a1.502 1.502 0 00-.55-.186L4.102 15H2.625l-.116-.006a1.126 1.126 0 01-1.003-1.005l-.006-.114v-4.5c0-.62.504-1.124 1.125-1.124h1.342a.75.75 0 00.66-.395l.048-.107 2.24-6.403a.75.75 0 01.833-.491ZM6.09 8.243A2.25 2.25 0 013.967 9.75H3v3.749h1.1a3 3 0 011.49.395l.202.116a7.503 7.503 0 003.724.99h2.703c.566 0 1.07-.363 1.248-.9a.61.61 0 00.032-.193v-.655l.44-.439a1.36 1.36 0 00.363-1.272l-.014-.065-.157-.675.413-.556a1.248 1.248 0 00-.999-1.995H10.5a1.501 1.501 0 01-1.467-1.815L9.5 4.257a1.5 1.5 0 00-1.22-1.794l-.157-.026L6.09 8.243Z",
  dislike: "m8.482 1.5.294.005a9.01 9.01 0 013.918 1.04l.257.143.203.116c.17.097.357.16.55.185l.194.012h1.477l.115.006c.53.054.95.475 1.004 1.005l.006.114v4.499c0 .621-.504 1.125-1.125 1.125h-1.343a.75.75 0 00-.66.395l-.048.107-2.24 6.402a.75.75 0 01-.832.491l-.78-.13a3 3 0 01-2.439-3.587L7.5 11.25H4.454a2.749 2.749 0 01-2.683-2.151 2.762 2.762 0 01.479-2.237l-.016-.065A2.862 2.862 0 013 4.125v-.032c0-.227.037-.453.108-.668l.08-.211A2.816 2.816 0 015.78 1.5h2.703ZM5.78 3c-.566 0-1.069.362-1.248.9a.613.613 0 00-.031.193v.654l-.44.44c-.333.332-.47.813-.364 1.271l.015.065.157.675-.413.557a1.248 1.248 0 00.999 1.995H7.5a1.501 1.501 0 011.467 1.815L8.5 13.742a1.5 1.5 0 001.22 1.794l.157.027 2.031-5.806a2.25 2.25 0 012.124-1.507H15V4.501h-1.102a3.001 3.001 0 01-1.489-.396l-.202-.116A7.504 7.504 0 008.482 3H5.78Z",
  pin: "M21.007 6.298 11.7.924l-.077-.04a.85.85 0 00-.772 1.51l.735.425-3.394 5.878-1.718.46a1.5 1.5 0 00-.91.698l-1.012 1.753a.75.75 0 00.274 1.024l9.479 5.473a.75.75 0 001.024-.275l1.01-1.752a1.501 1.501 0 00.15-1.14l-.46-1.715 3.395-5.88.734.425a.85.85 0 00.849-1.47Zm-11.083 3.4 3.243-5.617 4.373 2.525-3.242 5.616a2 2 0 00-.2 1.518l.407 1.517-.283.49-7.313-4.22.283-.49 1.518-.41a2 2 0 001.214-.93ZM7.15 21.814l3.395-5.88-1.96-1.13-3.393 5.879-.152 2.525 2.11-1.394Z",
  verified: "M12 1C5.925 1 1 5.925 1 12s4.925 11 11 11 11-4.925 11-11S18.075 1 12 1Zm5.707 7.293a1 1 0 010 1.414L10 17.414l-3.707-3.707a1 1 0 111.414-1.414L10 14.586l6.293-6.293a1 1 0 011.414 0Z",
  check: "M9.896 2.896 4.25 8.543 2.103 6.396l-.078-.064a.5.5 0 00-.629.771L4.25 9.957l6.354-6.354a.5.5 0 10-.708-.707Z",
  chevron: "M18.707 8.793a1 1 0 00-1.414 0L12 14.086 6.707 8.793a1 1 0 10-1.414 1.414L12 16.914l6.707-6.707a1 1 0 000-1.414Z",
  heartRim: "M16.25 2.5A6.56 6.56 0 0012 4.062 6.56 6.56 0 007.75 2.5C3.927 2.5 1 5.732 1 9.5c0 4.436 2.807 7.696 5.225 9.698a23.597 23.597 0 004.837 3.072l.095.044.029.013.01.004.005.003c.269-.61.535-1.222.799-1.834.797 1.834.799 1.834.799 1.834l.001-.001.003-.002.01-.004.03-.013.095-.044c.08-.037.19-.089.33-.157a23.6 23.6 0 004.507-2.915C20.193 17.196 23 13.936 23 9.5c0-3.768-2.927-7-6.75-7Zm0 2c2.623 0 4.75 2.239 4.75 5 0 7.089-9 11-9 11s-9-3.911-9-11c0-2.761 2.127-5 4.75-5a4.58 4.58 0 012.922 1.058A5 5 0 0112 7.265a5 5 0 011.328-1.707A4.58 4.58 0 0116.25 4.5Zm-3.453 17.834L12 20.5l-.797 1.834.797.347.797-.347Z",
  heart: "M16.25 3.5c-1.697 0-3.206.765-4.25 1.96C10.956 4.265 9.447 3.5 7.75 3.5 4.527 3.5 2 6.235 2 9.5c0 3.99 2.53 6.996 4.862 8.929 2.355 1.95 4.703 2.972 4.74 2.988l.398.174.398-.174c.037-.016 2.385-1.038 4.74-2.988C19.471 16.495 22 13.49 22 9.5c0-3.265-2.527-6-5.75-6Z",
  shield: "M3 4.998v9.857a6 6 0 003.365 5.39L12 23l5.635-2.755A6 6 0 0021 14.855V4.998a1 1 0 00-.656-.938L12 1 3.656 4.06A1 1 0 003 4.998Z",
};
const STAR = "M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z";

const YT_CHAT = {
  dark: { moderator: "#3EA6FF", member: "#2BA640", ink: "#F1F1F1", pill: "#F1F1F1", pillText: "#0F0F0F" },
  light: { moderator: "#065FD4", member: "#107516", ink: "#0F0F0F", pill: "#0F0F0F", pillText: "#F1F1F1" },
};

/** In the order YouTube draws them; the owner shows as a pill around the name. */
const youtubeChatBadges = (theme: ChatTheme): BadgeChoice[] => {
  const colors = YT_CHAT[theme];
  return [
    { id: "owner", label: msg("Owner"), url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="1" y="5" width="22" height="14" rx="7" fill="${colors.pill}"/></svg>`) },
    { id: "verified", label: msg("Verified"), url: icon(YT.verified, colors.ink) },
    { id: "moderator", label: msg("Moderator"), url: icon(YT.shield, colors.moderator) },
    { id: "member", label: msg("Member"), url: icon(STAR, colors.member) },
  ];
};
const YOUTUBE_CHAT_BADGES = { dark: youtubeChatBadges("dark"), light: youtubeChatBadges("light") };

const DISCORD_BADGES: BadgeChoice[] = [
  { id: "app", label: msg("App"), url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="1" y="6" width="22" height="12" rx="3" fill="#5865F2"/><text x="12" y="12" dy=".36em" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="8" font-weight="700" fill="#fff">APP</text></svg>`) },
];

export function badgeChoices(look: ChatLook, theme: ChatTheme = "dark"): BadgeChoice[] {
  if (look === "twitch") return TWITCH_BADGES;
  if (look === "kick") return KICK_BADGES;
  if (look === "youtube-chat") return YOUTUBE_CHAT_BADGES[theme];
  if (look === "tiktok-live") return TIKTOK_BADGES;
  if (look === "discord") return DISCORD_BADGES;
  return [];
}

/** Kick's own name colours, as its chat picks them. */
export const KICK_COLORS = ["#00F1FF", "#4CFF75", "#55FFC7", "#6F87FF", "#AAA9FF", "#BDFF28", "#E26EFF", "#E4D88F", "#E5FFAB", "#FEA0CF", "#FF2C56", "#FF4117", "#FF55B3", "#FFA600", "#FFAE76", "#FFFFFF"];

/** Discord's preset role colours. */
const DISCORD_COLORS = ["#1ABC9C", "#2ECC71", "#3498DB", "#9B59B6", "#E91E63", "#F1C40F", "#E67E22", "#E74C3C", "#95A5A6", "#607D8B", "#11806A", "#1F8B4C", "#206694", "#71368A", "#AD1457", "#C27C0E"];

export const nameColors = (look: ChatLook): string[] => (look === "kick" ? KICK_COLORS : look === "twitch" ? TWITCH_COLORS : look === "discord" ? DISCORD_COLORS : []);

function icon(path: string, fill: string, viewBox = "0 0 24 24"): string {
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><path d="${path}" fill="${fill}"/></svg>`);
}

// X's own icons, from x.com.
const X_ICONS = {
  verified: "M12 1.75c1.4 0 2.62.87 3.34 2.19 1.44-.43 2.92-.17 3.91.81s1.24 2.47.81 3.91c1.32.72 2.2 1.94 2.2 3.34s-.88 2.62-2.2 3.34c.43 1.44.18 2.92-.81 3.9-.99 1-2.47 1.25-3.91.82-.72 1.32-1.94 2.19-3.34 2.19s-2.62-.87-3.34-2.2c-1.44.44-2.92.18-3.9-.8-1-.99-1.24-2.47-.82-3.91-1.32-.72-2.19-1.95-2.19-3.34 0-1.4.87-2.62 2.2-3.34-.43-1.44-.18-2.92.8-3.9.99-1 2.47-1.25 3.91-.82.72-1.32 1.95-2.19 3.34-2.19M10.45 13.3l-2.23-2.25-1.42 1.4 3.7 3.75 6.24-6.77-1.47-1.36z",
  reply: "M1.75 10a8 8 0 0 1 8-8h4.37a8.13 8.13 0 0 1 3.93 15.24L10 21.7V18h-.07a8 8 0 0 1-8.18-8m2 0a6 6 0 0 0 6.14 6H12v2.3l5.09-2.8A6.13 6.13 0 0 0 14.12 4H9.75a6 6 0 0 0-6 6",
  repost: "M13.1 4q1.65-.01 2.71.06c.73.06 1.37.18 1.96.48a5 5 0 0 1 2.19 2.19 5 5 0 0 1 .48 1.96q.08 1.06.06 2.71v5.05l2.07-1.93 1.36 1.46-4.43 4.14-4.43-4.14 1.36-1.46 2.07 1.93V11.4c0-1.14 0-1.93-.05-2.55a3 3 0 0 0-.27-1.21 3 3 0 0 0-1.32-1.31 3 3 0 0 0-1.21-.28C15.03 6 14.24 6 13.1 6H11V4zM8.93 8.02 7.57 9.48 5.5 7.55v5.05c0 1.14 0 1.93.05 2.55.05.6.15.95.28 1.21a3 3 0 0 0 1.31 1.31c.26.14.61.23 1.22.28s1.4.05 2.54.05H13v2h-2.1q-1.64.02-2.7-.06a5 5 0 0 1-1.97-.48 5 5 0 0 1-2.18-2.19 5 5 0 0 1-.49-1.96q-.08-1.06-.06-2.7V7.54L1.43 9.48.07 8.02 4.5 3.88z",
  heart: "M17.06 3a5.7 5.7 0 0 1 4.81 3.16c.94 1.9.89 4.36-.54 6.98-1.42 2.61-4.2 5.4-8.83 8.09l-.5.29-.5-.3c-4.62-2.68-7.4-5.47-8.83-8.08S1.2 8.05 2.13 6.16a5.7 5.7 0 0 1 4.8-3.15c1.75-.09 3.56.6 5.07 2.15a6.6 6.6 0 0 1 5.06-2.15m-.1 2c-1.3-.06-2.86.55-4.15 2.3L12 8.4l-.81-1.1C9.9 5.55 8.35 4.94 7.04 5a3.7 3.7 0 0 0-3.12 2.05c-.6 1.2-.67 2.97.5 5.14 1.15 2.1 3.47 4.53 7.58 7 4.1-2.47 6.43-4.9 7.57-7 1.18-2.17 1.1-3.94.5-5.14A3.7 3.7 0 0 0 16.98 5",
  heartFilled: "M21.33 13.14c-1.42 2.61-4.2 5.4-8.82 8.09l-.5.29-.51-.3c-4.62-2.68-7.4-5.47-8.83-8.08S1.2 8.05 2.13 6.16a5.7 5.7 0 0 1 4.81-3.15c1.74-.09 3.55.6 5.06 2.15A6.6 6.6 0 0 1 17.06 3a5.7 5.7 0 0 1 4.81 3.15c.94 1.9.89 4.36-.54 6.98",
  views: "M6 21H4V11h2zm4.66 0h-2V3h2zm4.67 0h-2v-7h2zM20 21h-2V8h2z",
  bookmark: "M18.5 7c0-.72 0-1.2-.03-1.56a2 2 0 0 0-.13-.62 1.5 1.5 0 0 0-.66-.66c-.1-.05-.26-.1-.62-.13S16.22 4 15.5 4h-7c-.72 0-1.2 0-1.56.03s-.52.08-.62.13a1.5 1.5 0 0 0-.66.66c-.05.1-.1.26-.13.62-.03.37-.03.84-.03 1.56v11.33l6.5-3.46 6.5 3.46zm2 14.67L12 17.13l-8.5 4.54V7q-.01-1.03.04-1.72c.04-.48.12-.94.34-1.37a3.5 3.5 0 0 1 1.53-1.53c.43-.22.89-.3 1.37-.34q.7-.05 1.72-.04h7q1.02-.01 1.72.04c.48.04.94.12 1.37.34.66.34 1.2.87 1.53 1.53.22.43.3.89.34 1.37q.05.7.04 1.72z",
  share: "M5 16c0 .72 0 1.2.03 1.56s.08.52.13.62q.23.43.66.66c.1.05.26.1.62.13.37.03.84.03 1.56.03h8c.72 0 1.2 0 1.56-.03s.52-.08.62-.13q.43-.23.66-.66c.05-.1.1-.26.13-.62.03-.37.03-.84.03-1.56v-2h2v2q.01 1.02-.04 1.72a4 4 0 0 1-.34 1.37 3.5 3.5 0 0 1-1.53 1.53c-.43.22-.89.3-1.37.34q-.7.05-1.72.04H8q-1.03.01-1.72-.04a4 4 0 0 1-1.37-.34 3.5 3.5 0 0 1-1.53-1.53 4 4 0 0 1-.34-1.37Q2.99 17.02 3 16v-2h2zM17.7 8.04l-1.4 1.42-3.3-3.3V16h-2V6.16l-3.3 3.3-1.4-1.42 5.7-5.7z",
  more: "M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0m7 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0M7 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
};

// TikTok's own heart, verified tick and chevron, from its mobile site (48 × 48).
const TT = {
  heart: "M24 9.01703C19.0025 3.74266 11.4674 3.736 6.67302 8.56049C1.77566 13.4886 1.77566 21.4735 6.67302 26.4016L22.5814 42.4098C22.9568 42.7876 23.4674 43 24 43C24.5326 43 25.0432 42.7876 25.4186 42.4098L41.327 26.4016C46.2243 21.4735 46.2243 13.4886 41.327 8.56049C36.5326 3.736 28.9975 3.74266 24 9.01703ZM21.4938 12.2118C17.9849 8.07195 12.7825 8.08727 9.51028 11.3801C6.16324 14.7481 6.16324 20.214 9.51028 23.582L24 38.1627L38.4897 23.582C41.8368 20.214 41.8368 14.7481 38.4897 11.3801C35.2175 8.08727 30.0151 8.07195 26.5062 12.2118L26.455 12.2722L25.4186 13.3151C25.0432 13.6929 24.5326 13.9053 24 13.9053C23.4674 13.9053 22.9568 13.6929 22.5814 13.3151L21.545 12.2722L21.4938 12.2118Z",
  liked: "M10.4 12.2c3.76-3.68 9.69-3.66 13.6.42 3.91-4.08 9.84-4.1 13.6-.42a9.48 9.48 0 0 1 0 13.63L25.06 38.07a1.5 1.5 0 0 1-2.1 0L10.4 25.83a9.48 9.48 0 0 1 0-13.63Z",
  verifiedDisc: "M0 24a24 24 0 1 1 48 0 24 24 0 0 1-48 0Z",
  verifiedTick: "M37.12 15.88a3 3 0 0 1 0 4.24l-13.5 13.5a3 3 0 0 1-4.24 0l-8.5-8.5a3 3 0 1 1 4.24-4.24l6.38 6.38 11.38-11.38a3 3 0 0 1 4.24 0Z",
  chevron: "M21.8788 33.1213L7.58586 18.8284C7.19534 18.4379 7.19534 17.8047 7.58586 17.4142L10.4143 14.5858C10.8048 14.1953 11.438 14.1953 11.8285 14.5858L24.0001 26.7574L36.1716 14.5858C36.5622 14.1953 37.1953 14.1953 37.5859 14.5858L40.4143 17.4142C40.8048 17.8047 40.8048 18.4379 40.4143 18.8284L26.1214 33.1213C24.9498 34.2929 23.0503 34.2929 21.8788 33.1213Z",
};

// Instagram's own verified badge and hearts, from its web app.
const IG_VERIFIED = "M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z";
const IG_HEART = "M16.792 3.904A4.989 4.989 0 0 1 21.5 9.122c0 3.072-2.652 4.959-5.197 7.222-2.512 2.243-3.865 3.469-4.303 3.752-.477-.309-2.143-1.823-4.303-3.752C5.141 14.072 2.5 12.167 2.5 9.122a4.989 4.989 0 0 1 4.708-5.218 4.21 4.21 0 0 1 3.675 1.941c.84 1.175.98 1.763 1.12 1.763s.278-.588 1.11-1.766a4.17 4.17 0 0 1 3.679-1.938m0-2a6.04 6.04 0 0 0-4.797 2.127 6.052 6.052 0 0 0-4.787-2.127A6.985 6.985 0 0 0 .5 9.122c0 3.61 2.55 5.827 5.015 7.97.283.246.569.494.853.747l1.027.918a44.998 44.998 0 0 0 3.518 3.018 2 2 0 0 0 2.174 0 45.263 45.263 0 0 0 3.626-3.115l.922-.824c.293-.26.59-.519.885-.774 2.334-2.025 4.98-4.32 4.98-7.94a6.985 6.985 0 0 0-6.708-7.218Z";
const IG_HEART_FILLED = "M34.6 3.1c-4.5 0-7.9 1.8-10.6 5.6-2.7-3.7-6.1-5.5-10.6-5.5C6 3.1 0 9.6 0 17.6c0 7.3 5.4 12 10.6 16.5.6.5 1.3 1.1 1.9 1.7l2.3 2c4.4 3.9 6.6 5.9 7.6 6.5.5.3 1.1.5 1.6.5s1.1-.2 1.6-.5c1-.6 2.8-2.2 7.8-6.8l2-1.8c.7-.6 1.3-1.2 2-1.7C42.7 29.6 48 25 48 17.6c0-8-6-14.5-13.4-14.5z";

const AVATAR_COLORS = ["#E2502B", "#F09300", "#0B8043", "#1A73E8", "#8E24AA", "#D81B60", "#00897B", "#5C6BC0", "#6D4C41", "#039BE5"];

function letterAvatar(name: string): string {
  const letter = [...(name.replace(/^@/, "").trim() || "?")][0]!.toUpperCase();
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  const color = AVATAR_COLORS[hash % AVATAR_COLORS.length];
  const safe = letter.replace(/[<>&"']/g, "");
  return svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="${color}"/><text x="20" y="20" dy=".35em" text-anchor="middle" font-family="Roboto, Inter, Arial, sans-serif" font-size="19" font-weight="500" fill="#fff">${safe}</text></svg>`,
  );
}

const images = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(url: string): Promise<HTMLImageElement | null> {
  let loading = images.get(url);
  if (!loading) {
    loading = new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = url;
    });
    images.set(url, loading);
  }
  return loading;
}

// Twitch's chat still serves Inter 3.012, whose letters are a touch narrower than the site's Inter 4.
const FONT_FILES: Record<string, string> = { Roboto: robotoUrl, "TikTok Sans": tiktokSansUrl, "Inter 3": inter3Url, Geist: geistUrl, "Public Sans": publicSansUrl };
const fontLoads = new Map<string, Promise<unknown>>();

function loadFont(family: string, weights: number[]): Promise<unknown> {
  if (family === SYSTEM) return Promise.resolve();
  const key = `${family} ${weights.join(",")}`;
  let loading = fontLoads.get(key);
  if (!loading) {
    const file = FONT_FILES[family];
    if (file && ![...document.fonts].some((face) => face.family.replace(/"/g, "") === family)) {
      document.fonts.add(new FontFace(family, `url(${file})`, { weight: "100 900" }));
    }
    loading = Promise.all(weights.map((weight) => document.fonts.load(`${weight} 16px "${family}"`))).catch(() => fontLoads.delete(key));
    fontLoads.set(key, loading);
  }
  return loading;
}

/** Instagram writes comments in the device's own font: SF on Apple, Segoe on Windows, Roboto on Android. */
const SYSTEM = "system";
const SYSTEM_STACK = '-apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

const FAMILY: Record<ChatLook, string> = {
  twitch: "Inter 3",
  kick: "Inter",
  "youtube-chat": "Roboto",
  "tiktok-live": "TikTok Sans",
  discord: "Public Sans",
  youtube: "Roboto",
  tiktok: "TikTok Sans",
  instagram: SYSTEM,
  // X's Chirp isn't free; Geist is within 0.5% of its widths at both weights.
  x: "Geist",
};

type Ctx = CanvasRenderingContext2D;
type Pictures = Map<string, HTMLImageElement>;
/** `width`: how far a chat line's words reach, so a bubble can end there. */
type Piece = { height: number; width?: number; draw: (ctx: Ctx) => void };

const measurer = () => document.createElement("canvas").getContext("2d")!;

function fontOf(look: ChatLook, weight: number, size: number): string {
  if (FAMILY[look] === SYSTEM) return `${weight} ${size}px ${SYSTEM_STACK}`;
  return `${weight} ${size}px "${FAMILY[look]}", Inter, sans-serif`;
}

function measure(ctx: Ctx, text: string, font: string): number {
  ctx.font = font;
  return ctx.measureText(text).width;
}

/** How an app marks @mentions and #hashtags: its link colour; Discord also sets them on a tinted pill, a channel behind a hash. */
type Accent = { color: string; font?: string; pill?: { color: string; top: number; height: number }; channel?: HTMLImageElement };
const ACCENTED = /^[@#][\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)*/u;
const CHANNEL_ICON = 20;

/** Words that wrap at `width`, keeping the line breaks you typed. `baseline`: an alphabetic baseline this far into each line, instead of centring. */
function paragraph(ctx: Ctx, text: string, font: string, color: string, width: number, lineHeight: number, accent?: Accent, baseline?: number): Piece & { lines: number } {
  const accentFont = accent?.font ?? font;
  const leadOf = (word: string) => (accent ? ACCENTED.exec(word)?.[0] : undefined);
  const isChannel = (lead: string) => Boolean(accent?.channel && lead.startsWith("#"));
  const leadWidth = (lead: string) => (isChannel(lead) ? CHANNEL_ICON + measure(ctx, lead.slice(1), accentFont) : measure(ctx, lead, accentFont));
  const wordWidth = (word: string) => {
    const lead = leadOf(word);
    return lead ? leadWidth(lead) + measure(ctx, word.slice(lead.length), font) : measure(ctx, word, font);
  };
  const placed: { text: string; x: number; line: number }[] = [];
  let lines = 0;
  for (const part of text.split("\n")) {
    const tokens: ChatToken[] = words(part).map((word) => ({ kind: "text", text: word.text, width: word.space ? measure(ctx, word.text, font) : wordWidth(word.text), font, color, space: word.space }));
    const laid = wrapTokens(tokens, width, (piece, which) => measure(ctx, piece, which));
    for (const token of laid.placed) if (token.kind === "text") placed.push({ text: token.text, x: token.x, line: lines + token.line });
    lines += laid.lines;
  }
  return {
    lines,
    height: lines * lineHeight,
    draw: (target) => {
      target.textBaseline = baseline === undefined ? "middle" : "alphabetic";
      for (const token of placed) {
        const top = token.line * lineHeight;
        const y = baseline === undefined ? top + lineHeight / 2 : top + baseline;
        const lead = leadOf(token.text);
        target.font = font;
        target.fillStyle = color;
        if (!accent || !lead) {
          drawText(target, token.text, token.x, y);
          continue;
        }
        const channel = isChannel(lead);
        const width = leadWidth(lead);
        if (accent.pill) {
          target.fillStyle = accent.pill.color;
          target.beginPath();
          target.roundRect(token.x - 2, top + accent.pill.top, width + 4, accent.pill.height, 3);
          target.fill();
        }
        if (channel) target.drawImage(accent.channel!, token.x, top + 2.6, 16, 16);
        target.font = accentFont;
        target.fillStyle = accent.color;
        drawText(target, channel ? lead.slice(1) : lead, token.x + (channel ? CHANNEL_ICON : 0), y);
        if (lead.length < token.text.length) {
          target.font = font;
          target.fillStyle = color;
          drawText(target, token.text.slice(lead.length), token.x + width, y);
        }
      }
    },
  };
}

function drawRound(ctx: Ctx, image: HTMLImageElement | undefined, x: number, y: number, size: number) {
  if (!image) return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.clip();
  const ratio = image.naturalWidth / Math.max(1, image.naturalHeight);
  const width = ratio > 1 ? size * ratio : size;
  const height = ratio > 1 ? size : size / ratio;
  ctx.drawImage(image, x + (size - width) / 2, y + (size - height) / 2, width, height);
  ctx.restore();
}

function line(ctx: Ctx, text: string, font: string, color: string, x: number, middle: number, baseline: CanvasTextBaseline = "middle"): number {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = baseline;
  drawText(ctx, text, x, middle);
  return ctx.measureText(text).width;
}

const UNITS: Record<string, Intl.RelativeTimeFormatUnit> = { s: "second", m: "minute", min: "minute", h: "hour", d: "day", w: "week", mo: "month", y: "year" };

const AGO = /^(\d+)\s*(s|min|mo|m|h|d|w|y)$/i;

/** YouTube writes "2 hours ago" where the others write "2h". */
export function longTime(text: string): string {
  const match = AGO.exec(text);
  if (!match) return text;
  return new Intl.RelativeTimeFormat(intlLocale(), { numeric: "always" }).format(-Number(match[1]), UNITS[match[2]!.toLowerCase()]!);
}

const isOwnBadge = (id: string) => id.startsWith("data:");

const avatarUrl = (entry: ChatLine) => entry.avatar || letterAvatar(entry.name);

/* ---------------------------------- Chat ---------------------------------- */

type ChatLineLook = { size: number; line: number; nameWeight: number; badge: number; badgeGap: number; separator: string; avatar: number; avatarGap: number; padX: number; padY: number };

const CHAT_LINE: Record<"twitch" | "kick" | "youtube-chat", ChatLineLook> = {
  // Twitch: 14/22, 18px badges 3px apart, 16px in from the edges, 4px above and below each message.
  twitch: { size: 14, line: 22, nameWeight: 700, badge: 18, badgeGap: 3, separator: ":", avatar: 0, avatarGap: 0, padX: 16, padY: 4 },
  // Kick: 14px at 1.55, badges 18/13 of the text size, 20px in from the edges, rows 4px padded and 2px apart.
  kick: { size: 14, line: 21.7, nameWeight: 700, badge: 19.38, badgeGap: 4, separator: ":", avatar: 0, avatarGap: 0, padX: 20, padY: 4 },
  // YouTube: a 24px picture 16px from 14/20 Roboto, the name in grey, 2px before each badge, 8px to the words.
  "youtube-chat": { size: 14, line: 20, nameWeight: 500, badge: 16, badgeGap: 2, separator: "", avatar: 24, avatarGap: 16, padX: 24, padY: 4 },
};

const CHAT_COLORS = {
  twitch: { dark: { panel: "#18181B", text: "#EFEFF1" }, light: { panel: "#FFFFFF", text: "#0E0E10" } },
  kick: { dark: { panel: "#090B0F", text: "#FFFFFF" }, light: { panel: "#FFFFFF", text: "#090B0F" } },
  "youtube-chat": { dark: { panel: "#0F0F0F", text: "#FFFFFF", name: "#AAAAAA" }, light: { panel: "#FFFFFF", text: "#0F0F0F", name: "#606060" } },
};

const READABLE_AGAINST: Record<ChatTheme, number[]> = { light: [250, 249, 250], dark: [15, 14, 17] };
const linear = (value: number) => ((value /= 255) <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const luminance = (rgb: number[]) => 0.2126 * linear(rgb[0]!) + 0.7152 * linear(rgb[1]!) + 0.0722 * linear(rgb[2]!);
const contrast = (a: number[], b: number[]) => {
  const x = luminance(a) + 0.05;
  const y = luminance(b) + 0.05;
  return x > y ? x / y : y / x;
};

function toLab([r, g, b]: number[]): number[] {
  const f = (value: number) => ((value /= 255) > 0.04045 ? ((value + 0.055) / 1.055) ** 2.4 : value / 12.92);
  const red = f(r!);
  const green = f(g!);
  const blue = f(b!);
  const p = (value: number) => (value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116);
  const x = p((41.24 * red + 35.76 * green + 18.05 * blue) / 95.047);
  const y = p((21.26 * red + 71.52 * green + 7.22 * blue) / 100);
  const z = p((1.93 * red + 11.92 * green + 95.05 * blue) / 108.883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function fromLab([l, a, b]: number[]): number[] {
  let big: number;
  const i = l! <= 8 ? ((big = (100 * l!) / 903.3) / 100) * 7.787 + 16 / 116 : Math.cbrt((big = 100 * ((l! + 16) / 116) ** 3) / 100);
  // Twitch always cubes X and Z, skipping the low-light branch; copied so the colours come out the same.
  const x = (95.047 * (a! / 500 + i) ** 3) / 100;
  const y = big / 100;
  const z = (108.883 * (i - b! / 200) ** 3) / 100;
  const g = (value: number) => Math.min(Math.max(0, value > 0.0031308 ? 1.055 * value ** (1 / 2.4) - 0.055 : value * 12.92), 1) * 255;
  return [g(3.2406 * x - 1.5372 * y - 0.4986 * z), g(-0.9689 * x + 1.8758 * y + 0.0415 * z), g(0.0557 * x - 0.204 * y + 1.057 * z)];
}

/** Twitch's high-contrast names: a colour too faint for the theme is lightened or darkened in 10% steps until it reads. */
export function twitchReadable(hex: string, theme: ChatTheme): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return hex;
  let rgb = [0, 2, 4].map((at) => parseInt(match[1]!.slice(at, at + 2), 16));
  if (theme === "dark" && rgb.every((value) => value < 36)) return "#7A7A7A";
  const against = READABLE_AGAINST[theme];
  let ratio = contrast(rgb, against);
  if (ratio > 4.5) return hex;
  for (let step = 50; step >= 0 && ratio < 4.5; step--) {
    const lab = toLab(rgb);
    lab[0]! += (theme === "light" ? -0.1 : 0.1) * lab[0]!;
    rgb = fromLab(lab);
    ratio = contrast(rgb, against);
  }
  return `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

function youtubeName(entry: ChatLine, theme: ChatTheme): { color: string; pill?: string } {
  const colors = YT_CHAT[theme];
  if (entry.badges.includes("owner")) return { color: colors.pillText, pill: colors.pill };
  if (entry.badges.includes("moderator")) return { color: colors.moderator };
  if (entry.badges.includes("member")) return { color: colors.member };
  return { color: CHAT_COLORS["youtube-chat"][theme].name };
}

function chatLine(ctx: Ctx, entry: ChatLine, settings: ChatSettings, pictures: Pictures, width: number): Piece {
  const look = settings.look as "twitch" | "kick" | "youtube-chat";
  const spec = CHAT_LINE[look];
  const colors = CHAT_COLORS[look][settings.theme];
  const nameFont = fontOf(look, spec.nameWeight, spec.size);
  const textFont = fontOf(look, 400, spec.size);
  const youtube = look === "youtube-chat";
  const name = youtube ? youtubeName(entry, settings.theme) : { color: look === "twitch" ? twitchReadable(entry.color, settings.theme) : entry.color };
  // Twitch sets text on an alphabetic baseline; middle sits it up to a pixel high.
  const baseline = look === "twitch" ? Math.floor((spec.line - 17) / 2) + 14 : undefined;
  const choices = badgeChoices(look, settings.theme);
  const imageOf = (id: string, from = choices) => pictures.get(isOwnBadge(id) ? id : from.find((choice) => choice.id === id)!.url);

  const tokens: ChatToken[] = [];
  // Kick and YouTube keep their own badge order; Twitch shows them as ticked.
  const badgeIds = (look === "twitch" ? entry.badges : [...choices.map((choice) => choice.id).filter((id) => entry.badges.includes(id)), ...entry.badges.filter(isOwnBadge)]).filter((id) => (isOwnBadge(id) || choices.some((choice) => choice.id === id)) && !(youtube && id === "owner"));
  const label = youtube ? `@${(entry.name.trim() || "user").replace(/^@/, "")}` : entry.name.trim() || "user";
  const labelWidth = measure(ctx, label, nameFont);
  // The owner's badges sit inside the pill, in the pill's colour, which is the other theme's ink.
  const pillBadges = name.pill ? badgeIds.map((id) => imageOf(id, badgeChoices(look, settings.theme === "dark" ? "light" : "dark"))).filter((image) => image !== undefined) : [];
  const badges = () => {
    if (name.pill) return;
    for (const id of badgeIds) {
      const image = imageOf(id);
      if (image) tokens.push({ kind: "badge", image, width: spec.badge + spec.badgeGap, height: spec.badge });
    }
  };
  // YouTube puts its badges after the name, Twitch and Kick before it.
  if (!youtube) badges();
  tokens.push({ kind: "text", text: label, width: labelWidth + (name.pill ? 8 + pillBadges.length * (spec.badge + spec.badgeGap) : 0), font: nameFont, color: name.color });
  if (youtube) {
    badges();
    tokens.push({ kind: "text", text: " ", width: 8, font: textFont, color: colors.text, space: true });
  } else {
    // Kick writes the colon and the space after it in the name's bold.
    const separatorFont = look === "kick" ? nameFont : textFont;
    tokens.push({ kind: "text", text: spec.separator, width: measure(ctx, spec.separator, separatorFont), font: separatorFont, color: colors.text });
    tokens.push({ kind: "text", text: " ", width: measure(ctx, " ", separatorFont), font: separatorFont, color: colors.text, space: true });
  }
  for (const word of words(entry.text)) tokens.push({ kind: "text", text: word.text, width: measure(ctx, word.text, textFont), font: textFont, color: colors.text, space: word.space });

  const textLeft = spec.avatar ? spec.avatar + spec.avatarGap : 0;
  const laid = wrapTokens(tokens, Math.max(40, width - textLeft), (text, font) => measure(ctx, text, font));
  const height = Math.max(laid.lines * spec.line, spec.avatar);
  const avatar = spec.avatar ? pictures.get(avatarUrl(entry)) : undefined;

  return {
    height,
    width: Math.ceil(textLeft + laid.width),
    draw: (target) => {
      if (spec.avatar) drawRound(target, avatar, 0, laid.lines === 1 ? (height - spec.avatar) / 2 : 0, spec.avatar);
      const top = laid.lines === 1 ? (height - spec.line) / 2 : 0;
      target.textBaseline = "middle";
      for (const token of laid.placed) {
        const lineTop = top + token.line * spec.line;
        const middle = lineTop + spec.line / 2;
        const x = textLeft + token.x;
        if (token.kind === "badge") {
          // YouTube spaces before each badge, Twitch and Kick after.
          target.drawImage(token.image, x + (youtube ? spec.badgeGap : 0), middle - token.height / 2 + (baseline === undefined ? 0 : 0.44), token.width - spec.badgeGap, token.height);
        } else if (baseline !== undefined) {
          line(target, token.text, token.font, token.color, x, lineTop + baseline, "alphabetic");
        } else if (name.pill && token.font === nameFont) {
          target.fillStyle = name.pill;
          target.beginPath();
          target.roundRect(x, middle - 9, token.width, 18, 9);
          target.fill();
          line(target, token.text, token.font, token.color, x + 4, middle);
          pillBadges.forEach((image, index) => target.drawImage(image, x + 4 + labelWidth + spec.badgeGap + index * (spec.badge + spec.badgeGap), middle - spec.badge / 2, spec.badge, spec.badge));
        } else {
          line(target, token.text, token.font, token.color, x, middle);
        }
      }
    },
  };
}

async function tiktokLiveLines(entries: ChatLine[], settings: ChatSettings, scale: number): Promise<Piece[]> {
  const canvases = await Promise.all(
    entries.map((entry) =>
      renderChatMessage("tiktok", { name: entry.name, color: "#C9C9CB", text: entry.text, badges: entry.badges.filter((id) => isOwnBadge(id) || TIKTOK_BADGES.some((badge) => badge.id === id)), avatar: entry.avatar }, settings.background === "none" ? "none" : "bubble", scale, settings.width - 48),
    ),
  );
  return canvases.map((canvas) => ({ height: canvas.height / scale, width: canvas.width / scale, draw: (ctx) => ctx.drawImage(canvas, 0, 0, canvas.width / scale, canvas.height / scale) }));
}

/* -------------------------------- Comments -------------------------------- */

type Palette = { bg: string; text: string; muted: string; link: string; line: string; thread?: string; faint?: string; pill?: string; pillText?: string; chip?: string };

/** `reply`: this comment answers the one above; `answered`: the next one answers this one. */
type Place = { reply: boolean; answered: boolean };

const PALETTES: Record<"youtube" | "tiktok" | "instagram" | "x", Record<ChatTheme, Palette>> = {
  youtube: {
    dark: { bg: "#0F0F0F", text: "#F1F1F1", muted: "#AAAAAA", link: "#3EA6FF", line: "#3F3F3F", pill: "#F1F1F1", pillText: "#0F0F0F" },
    light: { bg: "#FFFFFF", text: "#0F0F0F", muted: "#606060", link: "#065FD4", line: "#E5E5E5", pill: "#0F0F0F", pillText: "#F1F1F1" },
  },
  tiktok: {
    dark: { bg: "#1E1E1E", text: "rgba(255, 255, 255, 0.9)", muted: "rgba(255, 255, 255, 0.5)", link: "#FE2C55", line: "rgba(255, 255, 255, 0.12)", chip: "rgba(255, 255, 255, 0.12)" },
    light: { bg: "#FFFFFF", text: "#161823", muted: "rgba(22, 24, 35, 0.5)", link: "#FE2C55", line: "rgba(22, 24, 35, 0.12)", chip: "rgba(22, 24, 35, 0.06)" },
  },
  instagram: { dark: { bg: "#0C1014", text: "#F5F5F5", muted: "#A8A8A8", link: "#708DFF", line: "#262626" }, light: { bg: "#FFFFFF", text: "#000000", muted: "#737373", link: "#4150F7", line: "#DBDBDB" } },
  x: {
    dark: { bg: "#000000", text: "#FFFFFF", muted: "#999999", link: "#1D9BF0", line: "rgba(255, 255, 255, 0.2)", thread: "rgba(255, 255, 255, 0.15)", faint: "#4D4D4D" },
    light: { bg: "#FFFFFF", text: "#000000", muted: "#666666", link: "#1D9BF0", line: "rgba(0, 0, 0, 0.06)", thread: "rgba(0, 0, 0, 0.15)", faint: "#B2B2B2" },
  },
};

function verifiedIcon(look: "youtube" | "tiktok" | "instagram" | "x", palette: Palette): string {
  switch (look) {
    case "youtube":
      return icon(YT.check, palette.text, "0 0 12 12");
    case "tiktok":
      return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path d="${TT.verifiedDisc}" fill="#20D5EC"/><path d="${TT.verifiedTick}" fill="#FFFFFF" fill-rule="evenodd"/></svg>`);
    case "instagram":
      return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path fill="#0095F6" fill-rule="evenodd" d="${IG_VERIFIED}"/></svg>`);
    case "x":
      return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#1D9BF0" fill-rule="evenodd" d="${X_ICONS.verified}"/></svg>`);
  }
}

/** Every picture a comment look draws, so they can all load before the first frame. */
function commentIcons(look: "youtube" | "tiktok" | "instagram" | "x", palette: Palette) {
  return {
    verified: verifiedIcon(look, palette),
    like: icon(YT.like, palette.text, "0 0 18 18"),
    dislike: icon(YT.dislike, palette.text, "0 0 18 18"),
    pillCheck: icon(YT.verified, palette.pillText ?? palette.text),
    ytChevron: icon(YT.chevron, palette.text),
    heartRim: icon(YT.heartRim, "#FFFFFF"),
    ytHeart: icon(YT.heart, "#FF0033"),
    heart: look === "instagram" ? icon(IG_HEART, palette.muted) : look === "x" ? icon(X_ICONS.heart, palette.muted) : svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path d="${TT.heart}" fill="${palette.muted}" fill-rule="evenodd"/></svg>`),
    heartFilled: look === "instagram" ? icon(IG_HEART_FILLED, "#FF3040", "0 0 48 48") : look === "x" ? icon(X_ICONS.heartFilled, "#F91880") : icon(TT.liked, "#FE2C55", "0 0 48 48"),
    reply: icon(X_ICONS.reply, palette.muted),
    repost: icon(X_ICONS.repost, palette.muted),
    views: icon(X_ICONS.views, palette.muted),
    bookmark: icon(X_ICONS.bookmark, palette.muted),
    share: icon(X_ICONS.share, palette.muted),
    more: icon(X_ICONS.more, palette.faint ?? palette.muted),
    pin: icon(YT.pin, palette.text),
    chevron: icon(TT.chevron, palette.muted, "0 0 48 48"),
  };
}

type Icons = ReturnType<typeof commentIcons>;

function youtubeComment(ctx: Ctx, entry: ChatLine, place: Place, palette: Palette, icons: Icons, pictures: Pictures, width: number, creatorAvatar?: HTMLImageElement): Piece {
  // A reply carries its 12px of space above it, so the thread line runs on unbroken.
  const lead = place.reply ? 12 : 0;
  const indent = place.reply ? 48 : 0;
  const size = place.reply ? 24 : 36;
  const left = indent + size + 16;
  const handle = entry.name.trim().replace(/^@?/, "@");
  const text = paragraph(ctx, entry.text, fontOf("youtube", 400, 14), palette.text, width - left, 20, { color: palette.link });
  const pinned = entry.pinned && !place.reply;
  const replies = place.reply || place.answered ? "" : entry.replies.trim();
  // An owner pill or a verified name makes the header 22 tall instead of 18.
  const tall = entry.creator || entry.verified;
  const headTop = lead + (pinned ? 26 : 0);
  const head = headTop + (tall ? 10 : 9);
  const textTop = headTop + (tall ? 24 : 22);
  const actionsTop = textTop + text.height + 4;
  const bar = entry.hearted ? 36 : 32;
  const repliesTop = actionsTop + bar + 12;
  const height = replies ? repliesTop + 40 : actionsTop + bar;
  const avatar = pictures.get(avatarUrl(entry));
  const get = (url: string) => pictures.get(url);
  return {
    height,
    draw: (target) => {
      target.strokeStyle = palette.line;
      target.lineWidth = 1;
      const elbow = (from: number, to: number) => {
        target.beginPath();
        target.moveTo(18.5, from);
        target.lineTo(18.5, to - 16);
        target.arcTo(18.5, to, 34.5, to, 16);
        target.lineTo(36, to);
        target.stroke();
      };
      const straight = (from: number, to: number) => {
        target.beginPath();
        target.moveTo(18.5, from);
        target.lineTo(18.5, to);
        target.stroke();
      };
      if (place.reply) {
        elbow(0, lead + 11.5);
        if (place.answered) straight(0, height);
      } else if (place.answered) straight(40, height);
      else if (replies) elbow(40, actionsTop + bar + 29.5);

      drawRound(target, avatar, indent, lead, size);
      if (pinned) {
        const pin = get(icons.pin);
        if (pin) target.drawImage(pin, left - 2, lead + 3, 12, 12);
        line(target, t("Pinned by {name}", { name: handle }), fontOf("youtube", 400, 12), palette.muted, left + 16, lead + 9);
      }
      let x = left;
      const nameFont = fontOf("youtube", 500, 12);
      if (entry.creator) {
        const nameWidth = measure(target, handle, nameFont);
        const w = nameWidth + 12 + (entry.verified ? 16 : 0);
        target.fillStyle = palette.pill ?? palette.line;
        target.beginPath();
        target.roundRect(x, head - 10, w, 20, 10);
        target.fill();
        line(target, handle, nameFont, palette.pillText ?? palette.text, x + 6, head);
        const check = entry.verified ? get(icons.pillCheck) : undefined;
        if (check) target.drawImage(check, x + 6 + nameWidth + 4, head - 6, 12, 12);
        x += w + 4;
      } else {
        x += line(target, handle, nameFont, palette.text, x, head) + 4;
        if (entry.verified) {
          const check = get(icons.verified);
          if (check) target.drawImage(check, x, head - 6, 12, 12);
          x += 12 + 4;
        }
      }
      if (entry.time.trim()) line(target, longTime(entry.time.trim()), fontOf("youtube", 400, 12), palette.muted, x, head);
      target.save();
      target.translate(left, textTop);
      text.draw(target);
      target.restore();

      const middle = actionsTop + bar / 2;
      const like = get(icons.like);
      if (like) target.drawImage(like, left - 1, middle - 9, 18, 18);
      const likes = entry.likes.trim();
      const likesWidth = likes ? line(target, likes, fontOf("youtube", 400, 12), palette.muted, left + 24, middle) : 0;
      const dislikeButton = left + 24 + likesWidth + 8;
      const dislike = get(icons.dislike);
      if (dislike) target.drawImage(dislike, dislikeButton + 7, middle - 9, 18, 18);
      x = dislikeButton + 32;
      if (entry.hearted) {
        target.fillStyle = "rgba(255, 255, 255, 0.12)";
        target.beginPath();
        target.arc(x + 18, middle, 13, 0, Math.PI * 2);
        target.fill();
        if (creatorAvatar) drawRound(target, creatorAvatar, x + 6, middle - 12, 24);
        else {
          target.fillStyle = palette.line;
          target.beginPath();
          target.arc(x + 18, middle, 12, 0, Math.PI * 2);
          target.fill();
        }
        const rim = get(icons.heartRim);
        const heart = get(icons.ytHeart);
        if (rim) target.drawImage(rim, x + 18, middle - 1, 15, 15);
        if (heart) target.drawImage(heart, x + 19, middle, 13, 13);
        x += 36;
      }
      // YouTube shows no Reply under the creator's own pinned comment.
      if (!(pinned && entry.creator)) line(target, t("Reply"), fontOf("youtube", 500, 12), palette.text, x + 20, middle);
      if (replies) {
        const center = repliesTop + 20;
        const label = repliesText("youtube", replies);
        const labelWidth = line(target, label, fontOf("youtube", 500, 14), palette.text, left, center);
        const chevron = get(icons.ytChevron);
        if (chevron) target.drawImage(chevron, left + labelWidth + 6, center - 12, 24, 24);
      }
    },
  };
}

function tiktokComment(ctx: Ctx, entry: ChatLine, place: Place, palette: Palette, icons: Icons, pictures: Pictures, width: number): Piece {
  const indent = place.reply ? 52 : 0;
  const size = place.reply ? 24 : 32;
  const left = indent + size + (place.reply ? 8 : 12);
  // The sheet is padded 12 on the left and 8 on the right; the like column is 40 wide.
  const column = width + 4 - 8 - 20;
  const body = column - 20 - left;
  // With a reply showing under it, TikTok and Instagram drop the "View replies" line.
  const replies = place.reply || place.answered ? "" : entry.replies.trim();
  const text = paragraph(ctx, entry.text, fontOf("tiktok", 400, 15), palette.text, body, 18);
  const textTop = 20;
  const metaTop = textTop + text.height + 4;
  const chipTop = metaTop + 17 + 4;
  const blockEnd = entry.hearted ? chipTop + 15 : metaTop + 17;
  const repliesTop = blockEnd + 8;
  const height = replies ? repliesTop + 16 : blockEnd;
  const avatar = pictures.get(avatarUrl(entry));
  const get = (url: string) => pictures.get(url);
  return {
    height,
    draw: (target) => {
      drawRound(target, avatar, indent, 0, size);
      let x = left;
      x += line(target, entry.name.trim() || "user", fontOf("tiktok", 700, 13), palette.muted, x, 9);
      if (entry.verified) {
        const badge = get(icons.verified);
        if (badge) target.drawImage(badge, x + 4, 2.5, 13, 13);
        x += 4 + 13;
      }
      if (entry.creator) {
        x += line(target, " ·", fontOf("tiktok", 700, 12), palette.text, x, 9);
        line(target, ` ${t("Creator")}`, fontOf("tiktok", 600, 13), "#FE2C55", x, 9);
      }
      target.save();
      target.translate(left, textTop);
      text.draw(target);
      target.restore();
      const metaMiddle = metaTop + 8.5;
      x = left;
      const metaFont = fontOf("tiktok", 400, 13);
      if (entry.time.trim()) x += line(target, entry.time.trim(), metaFont, palette.muted, x, metaMiddle) + 10;
      line(target, t("Reply"), metaFont, palette.muted, x, metaMiddle);
      if (entry.hearted) {
        const label = t("Liked by creator");
        const labelFont = fontOf("tiktok", 600, 12);
        target.fillStyle = palette.chip ?? palette.line;
        target.beginPath();
        target.roundRect(left, chipTop, measure(target, label, labelFont) + 8, 15, 2);
        target.fill();
        line(target, label, labelFont, palette.muted, left + 4, chipTop + 7.5);
      }
      const heart = get(entry.liked ? icons.heartFilled : icons.heart);
      if (heart) target.drawImage(heart, column - 10, 1.5, 20, 20);
      if (entry.likes.trim()) {
        target.textAlign = "center";
        line(target, entry.likes.trim(), metaFont, palette.muted, column, 30);
        target.textAlign = "left";
      }
      if (replies) {
        const center = repliesTop + 8;
        target.fillStyle = palette.muted;
        target.fillRect(left, center, 24, 1);
        const w = line(target, repliesText("tiktok", replies), fontOf("tiktok", 600, 13), palette.muted, left + 32, center);
        const chevron = get(icons.chevron);
        if (chevron) target.drawImage(chevron, left + 32 + w + 6, center - 7, 14, 14);
      }
    },
  };
}

function instagramComment(ctx: Ctx, entry: ChatLine, place: Place, palette: Palette, icons: Icons, pictures: Pictures, width: number): Piece {
  const indent = place.reply ? 44 : 0;
  const size = place.reply ? 24 : 32;
  const left = indent + size + 12;
  const right = 36;
  const body = width - left - right;
  const replies = place.reply || place.answered ? "" : entry.replies.trim();
  const text = paragraph(ctx, entry.text, fontOf("instagram", 400, 14), palette.text, body, 18, { color: palette.link });
  const textTop = 18;
  const metaTop = textTop + text.height + 8;
  const repliesTop = metaTop + 16 + 14;
  const height = replies ? repliesTop + 16 : metaTop + 16;
  const avatar = pictures.get(avatarUrl(entry));
  const get = (url: string) => pictures.get(url);
  return {
    height,
    draw: (target) => {
      drawRound(target, avatar, indent, 0, size);
      target.strokeStyle = "rgba(0, 0, 0, 0.098)";
      target.lineWidth = 1;
      target.beginPath();
      target.arc(indent + size / 2, size / 2, size / 2 - 0.5, 0, Math.PI * 2);
      target.stroke();
      let x = left;
      x += line(target, entry.name.trim() || "user", fontOf("instagram", 600, 13), palette.text, x, 8);
      if (entry.verified) {
        const badge = get(icons.verified);
        if (badge) target.drawImage(badge, x + 4, 3, 12, 12);
        x += 12 + 8;
      } else x += 4;
      if (entry.time.trim()) line(target, entry.time.trim(), fontOf("instagram", 400, 13), palette.muted, x, 8);
      target.save();
      target.translate(left, textTop);
      text.draw(target);
      target.restore();
      line(target, t("Reply"), fontOf("instagram", 600, 12), palette.muted, left, metaTop + 8);
      const heart = get(entry.liked ? icons.heartFilled : icons.heart);
      const column = width - right / 2;
      if (heart) target.drawImage(heart, column - 7, 10, 14, 14);
      if (entry.likes.trim()) {
        target.textAlign = "center";
        line(target, entry.likes.trim(), fontOf("instagram", 400, 12), palette.muted, column, 34);
        target.textAlign = "left";
      }
      if (replies) {
        const center = repliesTop + 8;
        target.fillStyle = palette.muted;
        target.fillRect(left, center, 24, 1);
        line(target, repliesText("instagram", replies), fontOf("instagram", 600, 12), palette.muted, left + 36, center);
      }
    },
  };
}

function xReply(ctx: Ctx, entry: ChatLine, place: Place, palette: Palette, icons: Icons, pictures: Pictures, width: number): Piece {
  const pad = 16;
  const left = pad + 40 + 8;
  const body = width - left - pad;
  const text = paragraph(ctx, entry.text, fontOf("x", 400, 15), palette.text, body, 20, { color: palette.link });
  const textTop = 34;
  const rowTop = textTop + text.height + 12;
  const height = rowTop + 20 + 12;
  const avatar = pictures.get(avatarUrl(entry));
  const get = (url: string) => pictures.get(url);
  return {
    height,
    draw: (target) => {
      // X joins a thread with a line between the pictures.
      target.fillStyle = palette.thread ?? palette.line;
      if (place.reply) {
        target.beginPath();
        target.roundRect(pad + 19, 0, 2, 8, [0, 0, 1, 1]);
        target.fill();
      }
      if (place.answered) {
        target.beginPath();
        target.roundRect(pad + 19, 12 + 40 + 4, 2, height - 56, [1, 1, 0, 0]);
        target.fill();
      }
      drawRound(target, avatar, pad, 12, 40);
      const head = 12 + 10;
      const muted = fontOf("x", 400, 15);
      let x = left;
      x += line(target, entry.name.trim() || "user", fontOf("x", 600, 15), palette.text, x, head) + 4;
      if (entry.verified) {
        const badge = get(icons.verified);
        if (badge) target.drawImage(badge, x, 14.5, 15, 15);
        x += 15 + 4;
      }
      const handle = entry.handle.trim() ? `@${entry.handle.trim().replace(/^@/, "")}` : "";
      if (handle) x += line(target, handle, muted, palette.muted, x, head);
      if (entry.time.trim()) {
        if (handle) x += 4 + line(target, "·", muted, palette.muted, x + 4, head) + 4;
        line(target, entry.time.trim(), muted, palette.muted, x, head);
      }
      const more = get(icons.more);
      if (more) target.drawImage(more, width - 35, 12, 16, 16);
      target.save();
      target.translate(left, textTop);
      text.draw(target);
      target.restore();
      const middle = rowTop + 10;
      const column = (width - 64 - 72) / 4;
      const slots: [string, string, string?][] = [
        [icons.reply, entry.replies.trim()],
        [icons.repost, entry.reposts.trim()],
        [entry.liked ? icons.heartFilled : icons.heart, entry.likes.trim(), entry.liked ? "#F91880" : undefined],
        [icons.views, entry.views.trim()],
      ];
      slots.forEach(([url, count, color], index) => {
        const iconX = left - 8 + index * column + (index === 3 && !count ? 8.63 : 10);
        const image = get(url);
        if (image) target.drawImage(image, iconX, middle - 9.375, 18.75, 18.75);
        if (count) line(target, count, fontOf("x", 400, 13), color ?? palette.muted, iconX + 22.75, middle);
      });
      const bookmark = get(icons.bookmark);
      const share = get(icons.share);
      if (bookmark) target.drawImage(bookmark, width - 71.37, middle - 9.375, 18.75, 18.75);
      if (share) target.drawImage(share, width - 35.37, middle - 9.375, 18.75, 18.75);
    },
  };
}

/* --------------------------------- Discord -------------------------------- */

// Discord's Ash theme, the grey most people know from before the 2025 refresh, and Light.
const DISCORD = {
  dark: { panel: "#323339", text: "#F3F3F4", muted: "#9D9EA5", spine: "#595A63", mention: "#CDD7FF" },
  light: { panel: "#FBFBFB", text: "#2E2E34", muted: "#70717A", spine: "#C5C6CA", mention: "#2E3C88" },
};
const DISCORD_MENTION_PILL = "rgba(88, 100, 242, 0.239)";
const DISCORD_HASH = "M10.99 3.16A1 1 0 1 0 9 2.84L8.15 8H4a1 1 0 0 0 0 2h3.82l-.67 4H3a1 1 0 1 0 0 2h3.82l-.8 4.84a1 1 0 0 0 1.97.32L8.85 16h4.97l-.8 4.84a1 1 0 0 0 1.97.32l.86-5.16H20a1 1 0 1 0 0-2h-3.82l.67-4H21a1 1 0 1 0 0-2h-3.82l.8-4.84a1 1 0 1 0-1.97-.32L15.15 8h-4.97l.8-4.84ZM14.15 14l.67-4H9.85l-.67 4h4.97Z";
const discordHash = (theme: ChatTheme) => icon(DISCORD_HASH, DISCORD[theme].mention);
/** Discord's gg sans isn't free. Public Sans at this size and weight matches its widths and ink at 400, 500 and 600. */
const discordFont = (weight: number, size: number) => fontOf("discord", Math.round(300 + (weight - 400) * 1.65), size * 0.92);

const DAY = 86_400_000;
const AGO_MS: Record<string, number> = { s: 1000, m: 60_000, min: 60_000, h: 3_600_000, d: DAY, w: 7 * DAY, mo: 30 * DAY, y: 365 * DAY };

/** Discord writes "Today at 4:20 PM", so "2h" becomes the clock time two hours ago. */
export function discordTime(text: string, now = new Date()): string {
  const match = AGO.exec(text);
  if (!match) return text;
  const when = new Date(now.getTime() - Number(match[1]) * AGO_MS[match[2]!.toLowerCase()]!);
  const clock = when.toLocaleTimeString(intlLocale(), { hour: "numeric", minute: "2-digit" });
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(when).setHours(0, 0, 0, 0)) / DAY);
  if (days === 0) return t("Today at {time}", { time: clock });
  if (days === 1) return t("Yesterday at {time}", { time: clock });
  return `${when.toLocaleDateString(intlLocale(), { year: "numeric", month: "2-digit", day: "2-digit" })} ${clock}`;
}

/** `text` on one line, cut with an ellipsis where it would pass `max`. */
function oneLine(ctx: Ctx, text: string, font: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (measure(ctx, flat, font) <= max) return flat;
  const letters = [...flat];
  let low = 0;
  let high = letters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (measure(ctx, `${letters.slice(0, middle).join("").trimEnd()}…`, font) <= max) low = middle;
    else high = middle - 1;
  }
  return `${letters.slice(0, low).join("").trimEnd()}…`;
}

/** `start`: a new group with picture and name; the same writer's next lines run on under it, as Discord groups them. */
function discordMessage(ctx: Ctx, entry: ChatLine, parent: ChatLine | undefined, start: boolean, first: boolean, theme: ChatTheme, pictures: Pictures, width: number): Piece {
  const colors = DISCORD[theme];
  const gutter = 72;
  const accent: Accent = { color: colors.mention, font: discordFont(500, 16), pill: { color: DISCORD_MENTION_PILL, top: 1, height: 20 }, channel: pictures.get(discordHash(theme)) };
  const text = paragraph(ctx, entry.text, discordFont(400, 16), colors.text, Math.max(40, width - gutter - 16), 22, accent, 16);
  const top = (start && !first ? 17 : 0) + 2;
  const replyBar = parent ? 22 : 0;
  const header = start ? 22 : 0;
  const textTop = top + replyBar + header;
  const height = textTop + Math.max(text.height, 22) + 2;
  const avatar = pictures.get(avatarUrl(entry));
  const parentAvatar = parent ? pictures.get(avatarUrl(parent)) : undefined;
  return {
    height,
    draw: (target) => {
      if (parent) {
        const middle = top + 9;
        target.strokeStyle = colors.spine;
        target.lineWidth = 2;
        target.beginPath();
        target.moveTo(36, top + replyBar - 2);
        target.lineTo(36, middle + 5);
        target.arcTo(36, middle, 41, middle, 5);
        target.lineTo(gutter - 4, middle);
        target.stroke();
        drawRound(target, parentAvatar, gutter, middle - 8, 16);
        const baseline = top + 14;
        const nameFont = discordFont(500, 14);
        const name = `@${parent.name.trim() || "user"}`;
        target.save();
        target.globalAlpha = 0.64;
        const nameWidth = line(target, name, nameFont, parent.color, gutter + 20, baseline, "alphabetic");
        target.restore();
        const previewFont = discordFont(400, 14);
        const rest = width - gutter - 20 - nameWidth - 4 - 16;
        if (rest > 24) line(target, oneLine(target, parent.text, previewFont, rest), previewFont, colors.text, gutter + 20 + nameWidth + 4, baseline, "alphabetic");
      }
      if (start) {
        const headerTop = top + replyBar;
        drawRound(target, avatar, 16, headerTop + 2, 40);
        const baseline = headerTop + 16;
        let x = gutter;
        x += line(target, entry.name.trim() || "user", discordFont(500, 16), entry.color, x, baseline, "alphabetic") + 4;
        if (entry.badges.includes("app")) {
          const font = discordFont(600, 12.8);
          const w = measure(target, "APP", font) + 8.8;
          target.fillStyle = "#5865F2";
          target.beginPath();
          target.roundRect(x, headerTop + 3.6, w, 15, 4);
          target.fill();
          line(target, "APP", font, "#FFFFFF", x + 4.4, headerTop + 3.6 + 12, "alphabetic");
          x += w + 4;
        } else x += 4;
        if (entry.time.trim()) line(target, discordTime(entry.time.trim()), discordFont(500, 12), colors.muted, x, baseline, "alphabetic");
      }
      target.save();
      target.translate(gutter, textTop);
      text.draw(target);
      target.restore();
    },
  };
}

/* --------------------------------- Drawing -------------------------------- */

export type ChatRow = { top: number; height: number; width: number };
export type ChatPicture = { canvas: HTMLCanvasElement; width: number; height: number; rows: ChatRow[] };

/** Looks whose sites draw text with `-webkit-font-smoothing: antialiased`, thinner than a canvas does by default on a Mac. */
const THIN_TEXT = new Set<ChatLook>(["discord", "x", "tiktok"]);

/** Draws `entries` as `settings.look` at `scale` times the size the app shows them. */
export async function renderChat(entries: ChatLine[], settings: ChatSettings, scale: number): Promise<ChatPicture> {
  const info = lookInfo(settings.look);
  const theme = info.themes.includes(settings.theme) ? settings.theme : info.themes[0]!;
  const background = info.backgrounds.length && !info.backgrounds.includes(settings.background) ? info.backgrounds[0]! : settings.background;
  const current: ChatSettings = { ...settings, theme, background };
  const look = settings.look;
  const width = Math.round(settings.width);

  const family = FAMILY[look];
  const fonts = loadFont(family, [400, 500, 600, 700]);
  const text = entries.map((entry) => `${entry.name} ${entry.text}`).join(" ");
  const palette = info.kind === "comments" ? PALETTES[look as keyof typeof PALETTES][theme] : undefined;
  const icons = palette ? commentIcons(look as keyof typeof PALETTES, palette) : undefined;
  const urls = new Set<string>([...(icons ? Object.values(icons) : []), ...badgeChoices(look, theme).map((badge) => badge.url), ...(look === "youtube-chat" ? badgeChoices(look, theme === "dark" ? "light" : "dark").map((badge) => badge.url) : [])]);
  if (hasAvatar(look)) for (const entry of entries) urls.add(avatarUrl(entry));
  if (look in CHAT_LINE) for (const badge of entries.flatMap((entry) => entry.badges)) if (isOwnBadge(badge)) urls.add(badge);
  if (look === "discord") urls.add(discordHash(theme));
  const pictures: Pictures = new Map();
  await Promise.all([
    fonts,
    emojiReady(text),
    ...[...urls].map((url) =>
      loadImage(url).then((image) => {
        if (image) pictures.set(url, image);
      }),
    ),
  ]);

  const ctx = measurer();
  let pieces: Piece[];
  let gap = 0;
  let padX = 0;
  let padY = 0;
  let padBottom: number | undefined;
  let divider = false;
  let fill: string | undefined;
  let radius = 0;
  let bubble: { color: string; padX: number; padY: number; radius: number } | undefined;

  if (look === "tiktok-live") {
    pieces = await tiktokLiveLines(entries, current, scale);
    gap = 6;
  } else if (look === "discord") {
    if (background === "box") {
      fill = DISCORD[theme].panel;
      padY = 16;
    }
    pieces = entries.map((entry, index) => {
      const previous = entries[index - 1];
      const parent = previous && entry.reply ? previous : undefined;
      const start = !previous || Boolean(parent) || previous.name.trim() !== entry.name.trim();
      return discordMessage(ctx, entry, parent, start, index === 0, theme, pictures, width);
    });
  } else if (info.kind === "chat") {
    const spec = CHAT_LINE[look as keyof typeof CHAT_LINE];
    const colors = CHAT_COLORS[look as keyof typeof CHAT_COLORS][theme];
    if (background === "box") {
      fill = colors.panel;
      padX = spec.padX;
      padY = look === "kick" ? 2 : look === "twitch" ? 0 : 4;
      if (look === "twitch") padBottom = 10;
      gap = look === "kick" ? 2 : 0;
      pieces = entries.map((entry) => chatLine(ctx, entry, current, pictures, width - spec.padX * 2)).map((piece) => ({ height: piece.height + spec.padY * 2, draw: (target) => (target.translate(0, spec.padY), piece.draw(target)) }));
    } else if (background === "bubbles") {
      bubble = { color: colors.panel, padX: 10, padY: spec.padY + 1, radius: 8 };
      gap = 6;
      pieces = entries.map((entry) => chatLine(ctx, entry, current, pictures, width - 20));
    } else {
      gap = 2;
      pieces = entries.map((entry) => chatLine(ctx, entry, current, pictures, width));
    }
  } else {
    fill = palette!.bg;
    radius = look === "x" ? 0 : 12;
    padY = look === "x" ? 0 : 16;
    padX = look === "x" ? 0 : look === "tiktok" ? 12 : 16;
    gap = look === "x" ? 0 : look === "instagram" ? 24 : 16;
    divider = look === "x";
    const inner = width - padX * 2;
    const creator = entries.find((entry) => entry.creator);
    const creatorAvatar = creator ? pictures.get(avatarUrl(creator)) : undefined;
    pieces = entries.map((entry, index) => {
      const place = { reply: index > 0 && entry.reply, answered: Boolean(entries[index + 1]?.reply) };
      if (look === "youtube") return youtubeComment(ctx, entry, place, palette!, icons!, pictures, inner, creatorAvatar);
      if (look === "tiktok") return tiktokComment(ctx, entry, place, palette!, icons!, pictures, inner);
      if (look === "instagram") return instagramComment(ctx, entry, place, palette!, icons!, pictures, inner);
      return xReply(ctx, entry, place, palette!, icons!, pictures, inner);
    });
  }

  // Bubbles hug their words; everything else is as wide as asked.
  const bubbleSizes = bubble ? pieces.map((piece) => (piece.width ?? 0) + bubble.padX * 2) : [];
  // YouTube keeps a reply's space inside it, so nothing goes between a comment and its reply.
  // TikTok spaces a reply 8 under the comment it answers.
  const gapAfter = (index: number) => (index >= pieces.length - 1 ? 0 : !entries[index + 1]!.reply ? gap : look === "youtube" ? 0 : look === "tiktok" ? 8 : gap);
  const contentHeight = pieces.reduce((sum, piece, index) => sum + piece.height + (bubble ? bubble.padY * 2 : 0) + gapAfter(index), 0);
  const pictureWidth = bubble ? Math.max(1, ...bubbleSizes) : look === "tiktok-live" ? Math.max(1, ...pieces.map((piece) => piece.width ?? 0)) : width;
  const height = Math.max(1, Math.ceil(contentHeight + padY + (padBottom ?? padY)));

  const canvas = document.createElement("canvas");
  const rows: ChatRow[] = [];
  // Chrome on macOS thickens canvas text unless the canvas is in the page with the smoothing these sites set.
  if (THIN_TEXT.has(look)) {
    canvas.style.cssText = "display:none;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale";
    document.body.append(canvas);
  }
  try {
    canvas.width = Math.ceil(pictureWidth * scale);
    canvas.height = Math.ceil(height * scale);
    const out = canvas.getContext("2d")!;
    out.imageSmoothingQuality = "high";
    out.scale(scale, scale);
    if (fill) {
      out.fillStyle = fill;
      out.beginPath();
      out.roundRect(0, 0, pictureWidth, height, radius);
      out.fill();
    }
    if (background === "none" && info.kind === "chat" && look !== "tiktok-live") {
      out.shadowColor = "rgba(0, 0, 0, 0.75)";
      out.shadowBlur = 3;
      out.shadowOffsetY = 1;
    }
    let y = padY;
    pieces.forEach((piece, index) => {
      rows.push({ top: y, height: piece.height + (bubble ? bubble.padY * 2 : 0), width: bubble ? bubbleSizes[index]! : look === "tiktok-live" ? (piece.width ?? pictureWidth) : pictureWidth });
      if (bubble) {
        out.save();
        out.shadowColor = "transparent";
        out.fillStyle = bubble.color;
        out.beginPath();
        out.roundRect(0, y, bubbleSizes[index]!, piece.height + bubble.padY * 2, bubble.radius);
        out.fill();
        out.restore();
      }
      out.save();
      out.translate(padX + (bubble ? bubble.padX : 0), y + (bubble ? bubble.padY : 0));
      piece.draw(out);
      out.restore();
      y += piece.height + (bubble ? bubble.padY * 2 : 0);
      if (divider && index < pieces.length - 1 && !entries[index + 1]!.reply) {
        out.fillStyle = palette!.line;
        out.fillRect(0, y, pictureWidth, 1);
      }
      y += gapAfter(index);
    });
  } finally {
    canvas.remove();
    canvas.removeAttribute("style");
  }
  return { canvas, width: pictureWidth, height, rows };
}

export function chatFile(look: ChatLook): string {
  return `${lookInfo(look).name.replace(/[\\/:*?"<>|]+/g, "")}.png`;
}

