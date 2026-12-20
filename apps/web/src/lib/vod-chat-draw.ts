/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A VOD part's chat as Twitch's own chat draws it, on a 1080p frame. The cutting view draws it over the player,
// and services/clips draws the same into the video (bundled by services/clips/scripts/build-vod-chat-draw.mjs),
// so this module may use nothing but a 2D canvas. Sizes measured on twitch.tv's chat replay, December 2026.

export type ChatSize = "small" | "medium" | "large";
export type ChatBackdrop = "twitch" | "dim" | "none";
/** `x` and `y` place the chat from 0, at the left or top edge, to 1, at the right or bottom, whatever its size. */
export type ChatLook = { badges: boolean; size: ChatSize; background: ChatBackdrop; fade: boolean; x: number; y: number };

export const DEFAULT_CHAT_LOOK: ChatLook = { badges: true, size: "medium", background: "none", fade: false, x: 0, y: 1 };
export const CHAT_SIZES: readonly ChatSize[] = ["small", "medium", "large"];
export const CHAT_BACKDROPS: readonly ChatBackdrop[] = ["twitch", "dim", "none"];

/** A saved look, with anything missing or unknown at its default. */
export function chatLookOf(value: unknown): ChatLook {
  const saved = (value && typeof value === "object" ? value : {}) as Partial<Record<keyof ChatLook | "corner", unknown>>;
  const pick = <T>(options: readonly T[], given: unknown, fallback: T) => (options.includes(given as T) ? (given as T) : fallback);
  const place = (given: unknown, fallback: number) => (typeof given === "number" && Number.isFinite(given) ? Math.min(1, Math.max(0, given)) : fallback);
  // Looks saved before the chat could go anywhere name a corner instead.
  const corner = typeof saved.corner === "string" ? saved.corner : "";
  return {
    badges: typeof saved.badges === "boolean" ? saved.badges : DEFAULT_CHAT_LOOK.badges,
    size: pick(CHAT_SIZES, saved.size, DEFAULT_CHAT_LOOK.size),
    background: pick(CHAT_BACKDROPS, saved.background, DEFAULT_CHAT_LOOK.background),
    fade: typeof saved.fade === "boolean" ? saved.fade : DEFAULT_CHAT_LOOK.fade,
    x: place(saved.x, corner.endsWith("left") ? 0 : corner.endsWith("right") ? 1 : DEFAULT_CHAT_LOOK.x),
    y: place(saved.y, corner.startsWith("top") ? 0 : corner.startsWith("bottom") ? 1 : DEFAULT_CHAT_LOOK.y),
  };
}

/** One chat message as Twitch sends it: emotes by id among the words, badges as "set/version". */
export type VideoPart = { text: string; emote?: string };
export type VideoMessage = { id: string; t: number; name: string; login: string; color: string; badges: string[]; parts: VideoPart[] };

type CommentNode = {
  id?: string;
  contentOffsetSeconds?: number;
  commenter?: { displayName?: string; login?: string } | null;
  message?: { fragments?: { text?: string; emote?: { emoteID?: string } | null }[]; userColor?: string | null; userBadges?: { setID?: string; version?: string }[] | null } | null;
};

/** A comment from Twitch's VideoCommentsByOffsetOrCursor, or null when it can't be read. */
export function videoMessageOf(node: CommentNode | null | undefined): VideoMessage | null {
  if (!node?.id || !Number.isFinite(node.contentOffsetSeconds)) return null;
  const parts = (node.message?.fragments ?? []).flatMap((part): VideoPart[] => {
    const text = String(part.text ?? "");
    const emote = part.emote?.emoteID;
    return text ? [emote ? { text: text.trim(), emote: String(emote) } : { text }] : [];
  });
  return {
    id: node.id,
    t: Number(node.contentOffsetSeconds),
    name: String(node.commenter?.displayName || node.commenter?.login || "").trim(),
    login: String(node.commenter?.login ?? "").trim(),
    color: /^#[0-9a-f]{6}$/i.test(node.message?.userColor ?? "") ? node.message!.userColor!.toUpperCase() : "",
    badges: (node.message?.userBadges ?? []).flatMap((badge) => (badge?.setID && badge.version ? [`${badge.setID}/${badge.version}`] : [])),
    parts,
  };
}

/** Twitch's colours for names that never chose one. */
const DEFAULT_COLORS = ["#FF0000", "#0000FF", "#008000", "#B22222", "#FF7F50", "#9ACD32", "#FF4500", "#2E8B57", "#DAA520", "#D2691E", "#5F9EA0", "#1E90FF", "#FF69B4", "#8A2BE2", "#00FF7F"];
export function nameColorOf(message: Pick<VideoMessage, "color" | "login" | "name">): string {
  if (message.color) return message.color;
  const name = message.login || message.name || "?";
  return DEFAULT_COLORS[(name.charCodeAt(0) + name.charCodeAt(name.length - 1)) % DEFAULT_COLORS.length]!;
}

export const emoteUrl = (id: string) => `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(id)}/static/dark/3.0`;

const GQL = "https://gql.twitch.tv/gql";
const CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";

/** Every badge a broadcast's chat can show, "set/version" → picture: Twitch's own, then its channel's, which win. */
export async function badgeUrlsOf(vod: string, fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<Map<string, string>> {
  const query = `query { badges { setID version imageURL(size: QUADRUPLE) } video(id: ${JSON.stringify(vod)}) { owner { broadcastBadges { setID version imageURL(size: QUADRUPLE) } } } }`;
  const response = await fetchImpl(GQL, { method: "POST", headers: { "Client-ID": CLIENT_ID, "Content-Type": "application/json" }, body: JSON.stringify({ query }), signal });
  if (!response.ok) throw new Error(`Twitch answered ${response.status}`);
  type Badge = { setID?: string; version?: string; imageURL?: string };
  const body = (await response.json()) as { data?: { badges?: Badge[]; video?: { owner?: { broadcastBadges?: Badge[] } | null } | null } };
  const urls = new Map<string, string>();
  for (const badge of [...(body.data?.badges ?? []), ...(body.data?.video?.owner?.broadcastBadges ?? [])]) {
    if (badge.setID && badge.version && /^https:\/\/static-cdn\.jtvnw\.net\//.test(badge.imageURL ?? "")) urls.set(`${badge.setID}/${badge.version}`, badge.imageURL!);
  }
  return urls;
}

/** The 2D canvas both the browser and services/clips draw on. */
export type ChatPicture = { width: number; height: number };
export type ChatCanvas = {
  font: string;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineJoin: string;
  globalCompositeOperation: string;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  textBaseline: string;
  measureText(text: string): { width: number };
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): { addColorStop(offset: number, color: string): void };
  fillRect(x: number, y: number, width: number, height: number): void;
  clearRect(x: number, y: number, width: number, height: number): void;
  drawImage(image: never, x: number, y: number, width: number, height: number): void;
  save(): void;
  restore(): void;
  scale(x: number, y: number): void;
};
/** Badge and emote pictures: `has` says whether one exists to make room for, `get` gives it once loaded. */
export type ChatPictures = { hasBadge(id: string): boolean; badge(id: string): ChatPicture | null; emote(id: string): ChatPicture | null };

// Twitch's chat in its own CSS pixels. Text is Inter 14/20 in #EFEFF1; names bold; badges 18 px, 3 px apart,
// raised 0.75 px (vertical-align: middle, margin-bottom 1.5 px); emotes 28 px, overflowing the line (margin -5 px).
const FONT = 14;
const LINE = 20;
const TEXT = "#EFEFF1";
const BADGE = 18;
const BADGE_GAP = 3;
const EMOTE = 28;
/** After the colon; it's padding, not a space. */
const COLON_GAP = 4;
/** Inter's ascender and x-height, in em: where the baseline sits in a 20 px line, and what "middle" means. */
const ASCENT = 1984 / 2048;
const DESCENT = 494 / 2048;
const X_HEIGHT = 1118 / 2048;
const BASELINE = (LINE - (ASCENT + DESCENT) * FONT) / 2 + ASCENT * FONT;
const MIDDLE = BASELINE - (X_HEIGHT * FONT) / 2;
/** A message's padding inside the panel, and the panel's size: Twitch's chat column is 340 wide. */
const PAD_X = 10;
const PAD_Y = 5;
const PANEL_WIDTH = 340;
const PANEL_HEIGHT = 240;
const PANEL = "#18181B";
/** Twitch pixels to 1080p pixels, for each size. */
const SCALES: Record<ChatSize, number> = { small: 1.5, medium: 1.9, large: 2.4 };
/** 1080p pixels between the chat and the video's edges. */
const EDGE = 32;
/** With fade on, how much of the panel above the newest message the older ones fade out over. */
const FADE = 0.5;
/** Seconds a message stays on the video. */
export const VIDEO_CHAT_SECONDS = 30;

export const chatFont = (weight: number) => `${weight} ${FONT}px Inter, sans-serif`;

const boxSize = (size: ChatSize) => ({ width: Math.round(PANEL_WIDTH * SCALES[size]), height: Math.round(PANEL_HEIGHT * SCALES[size]) });

/** Where the chat sits on a 1080p frame (1920 × 1080), always inside its edges. */
export function chatBox(look: ChatLook): { x: number; y: number; width: number; height: number } {
  const { width, height } = boxSize(look.size);
  return { x: Math.round(EDGE + look.x * (1920 - EDGE * 2 - width)), y: Math.round(EDGE + look.y * (1080 - EDGE * 2 - height)), width, height };
}

/** The `x` and `y` that put the chat's box with its top left at `left`, `top` on a 1080p frame, or as near as fits. */
export function chatPlaceAt(size: ChatSize, left: number, top: number): { x: number; y: number } {
  const { width, height } = boxSize(size);
  const fraction = (at: number, room: number) => Math.min(1, Math.max(0, (at - EDGE) / room));
  return { x: fraction(left, 1920 - EDGE * 2 - width), y: fraction(top, 1080 - EDGE * 2 - height) };
}

/** Whether new messages push the older ones down, as in the top half, or up, as Twitch's chat does. */
const stacksDown = (look: ChatLook) => look.y < 0.5;

type Token = { kind: "badge"; id: string; width: number } | { kind: "emote"; id: string; width: number } | { kind: "text"; text: string; width: number; font: string; color: string; space?: boolean };
type Placed = Token & { x: number; line: number };
export type LaidOut = { message: VideoMessage; placed: Placed[]; height: number };

/** A message laid out in Twitch pixels: its pieces on their lines, and its height with padding. */
export function layOut(ctx: Pick<ChatCanvas, "font" | "measureText">, message: VideoMessage, look: ChatLook, pictures: Pick<ChatPictures, "hasBadge">, keepEmoji = true): LaidOut {
  const measure = (text: string, font: string) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
  const bold = chatFont(700);
  const plain = chatFont(400);
  const color = nameColorOf(message);
  const tokens: Token[] = [];
  if (look.badges) for (const id of message.badges) if (pictures.hasBadge(id)) tokens.push({ kind: "badge", id, width: BADGE + BADGE_GAP });
  const name = message.name || message.login;
  tokens.push({ kind: "text", text: name, width: measure(name, bold), font: bold, color });
  // Twitch adds the login when the shown name isn't it, as with names in other scripts.
  if (message.login && name.toLowerCase() !== message.login.toLowerCase()) {
    const login = ` (${message.login})`;
    tokens.push({ kind: "text", text: login, width: measure(login, plain), font: plain, color });
  }
  tokens.push({ kind: "text", text: ":", width: measure(":", plain) + COLON_GAP, font: plain, color: TEXT });
  for (const part of message.parts) {
    if (part.emote) {
      tokens.push({ kind: "emote", id: part.emote, width: EMOTE });
      continue;
    }
    const text = keepEmoji ? part.text : part.text.replace(/\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u{FE0F}|\u{200D}/gu, "");
    for (const word of text.match(/\s+|\S+/g) ?? []) {
      if (/^\s/.test(word)) tokens.push({ kind: "text", text: " ", width: measure(" ", plain), font: plain, color: TEXT, space: true });
      else tokens.push({ kind: "text", text: word, width: measure(word, plain), font: plain, color: TEXT });
    }
  }

  const room = PANEL_WIDTH - PAD_X * 2;
  const placed: Placed[] = [];
  let x = 0;
  let line = 0;
  const put = (token: Token) => {
    placed.push({ ...token, x, line });
    x += token.width;
  };
  const trailingSpace = () => {
    while (placed.at(-1)?.kind === "text" && (placed.at(-1) as { space?: boolean }).space) placed.pop();
  };
  for (const token of tokens) {
    if (token.kind === "text" && token.space) {
      if (x > 0) put(token);
      continue;
    }
    if (token.kind === "text" && token.width > room) {
      // A word longer than a line goes on where the line is and breaks between letters, as word-break: break-word does.
      let piece = "";
      for (const letter of token.text) {
        if (piece && x + measure(piece + letter, token.font) > room) {
          put({ ...token, text: piece, width: measure(piece, token.font) });
          line += 1;
          x = 0;
          piece = letter;
        } else piece += letter;
      }
      if (piece) put({ ...token, text: piece, width: measure(piece, token.font) });
      continue;
    }
    if (x > 0 && x + token.width > room) {
      trailingSpace();
      line += 1;
      x = 0;
    }
    put(token);
  }
  trailingSpace();
  return { message, placed, height: (line + 1) * LINE + PAD_Y * 2 };
}

/**
 * The messages on the video at `now`, oldest first, each laid out: those from the last VIDEO_CHAT_SECONDS that fit
 * the panel, newest kept. `messages` are in order of `at`, when each shows; `layOutOne` is `layOut`, kept by the caller.
 */
export function chatShown<T extends { at: number }>(messages: readonly T[], now: number, layOutOne: (message: T) => LaidOut): LaidOut[] {
  const shown: LaidOut[] = [];
  let used = 0;
  let index = messages.length;
  while (index > 0 && messages[index - 1]!.at > now) index -= 1;
  for (let i = index - 1; i >= 0; i--) {
    if (messages[i]!.at <= now - VIDEO_CHAT_SECONDS) break;
    const laid = layOutOne(messages[i]!);
    if (shown.length && used + laid.height > PANEL_HEIGHT) break;
    shown.unshift(laid);
    used += laid.height;
  }
  return shown;
}

/**
 * Draws `shown` into the chat's box, with the canvas's (0, 0) at the box's corner and `unit` canvas pixels to a
 * 1080p pixel. The canvas is the box's size; what was there is cleared.
 */
export function drawChat(ctx: ChatCanvas, shown: readonly LaidOut[], look: ChatLook, pictures: ChatPictures, unit: number) {
  const box = chatBox(look);
  const scale = SCALES[look.size] * unit;
  ctx.clearRect(0, 0, Math.ceil(box.width * unit) + 2, Math.ceil(box.height * unit) + 2);
  if (!shown.length) return;
  const height = shown.reduce((sum, laid) => sum + laid.height, 0);
  ctx.save();
  ctx.scale(scale, scale);
  let y = stacksDown(look) ? 0 : PANEL_HEIGHT - height;
  if (look.background !== "none") {
    ctx.fillStyle = look.background === "twitch" ? PANEL : "rgba(24, 24, 27, 0.6)";
    ctx.fillRect(0, y, PANEL_WIDTH, height);
  }
  // With no panel, an outline keeps the words readable on snow as well as on night.
  const outline = look.background === "none";
  if (outline) {
    ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
    ctx.shadowBlur = 2 * scale;
  }
  ctx.textBaseline = "alphabetic";
  for (const laid of shown) {
    const top = y + PAD_Y;
    for (const token of laid.placed) {
      const left = PAD_X + token.x;
      const lineTop = top + token.line * LINE;
      if (token.kind === "badge") {
        const picture = pictures.badge(token.id);
        if (picture) ctx.drawImage(picture as never, left, lineTop + MIDDLE - BADGE / 2 - 0.75, BADGE, BADGE);
      } else if (token.kind === "emote") {
        const picture = pictures.emote(token.id);
        if (picture) ctx.drawImage(picture as never, left, lineTop + MIDDLE - EMOTE / 2, EMOTE, EMOTE);
      } else if (!token.space) {
        ctx.font = token.font;
        if (outline) ctx.strokeText(token.text, left, lineTop + BASELINE);
        ctx.fillStyle = token.color;
        ctx.fillText(token.text, left, lineTop + BASELINE);
      }
    }
    y += laid.height;
  }
  if (look.fade) {
    // Measured up from the newest message, so a few messages near the top aren't faded.
    const top = y - PANEL_HEIGHT;
    const fade = ctx.createLinearGradient(0, top, 0, top + PANEL_HEIGHT * FADE);
    fade.addColorStop(0, "rgba(0, 0, 0, 0)");
    fade.addColorStop(1, "rgba(0, 0, 0, 1)");
    ctx.shadowColor = "transparent";
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = fade;
    // Over the whole canvas: browsers clear what a destination-in fill leaves out, Skia leaves it alone.
    ctx.fillRect(-EMOTE, -EMOTE, PANEL_WIDTH + EMOTE * 2, PANEL_HEIGHT + EMOTE * 2);
  }
  ctx.restore();
}
